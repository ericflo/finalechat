import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchShortcut } from "../lib/useSearchShortcut";
import { useSearchPattern } from "../lib/useSearchPattern";
import { fileVariants } from "../lib/fileVariants";
import { FilePeek } from "./FilePeek";
import { FileName } from "./FileName";
import { api, APIError } from "../lib/api";
import { getState, onMessageRemoved, useStore } from "../lib/store";
import { dayLabel, fullDateTime, sameDay, serverNow, shortTime } from "../lib/time";
import type { Attachment } from "../lib/types";
import { canPreviewText, TextPreviewButton } from "./TextPreview";
import { PairTray, useFilePair, type Pair } from "./FilePair";
import { humanSize, ImageViewer } from "./Attachments";
import { IconBook, IconClose, IconCompare, IconDown, IconDownload, IconFile, IconFolder, IconGrid, IconList, IconMessage, IconSearch } from "./Icons";
import "./thread-files.css";

const filters = [["", "All"], ["image", "Images"], ["file", "Other files"]] as const;
type Kind = (typeof filters)[number][0];
type Layout = "grid" | "list";
const layoutKey = "fc.files.layout";
function preferredLayout(): Layout {
  try { return localStorage.getItem(layoutKey) === "list" ? "list" : "grid"; }
  catch { return "grid"; }
}

type Props = { thread: string; title: string; onClose: () => void; onMessage: (id: string) => void };

export function ThreadFiles({ thread, title, onClose, onMessage }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useSearchShortcut(input);
  const [layout, setLayout] = useState(preferredLayout);
  const anchor = useRef<{ row: HTMLElement; top: number } | null>(null);
  const changeLayout = (next: Layout) => {
    if (next === layout) return;
    const list = dialog.current?.querySelector(".files-scroll");
    if (list && list.scrollTop > 0) {
      const edge = list.getBoundingClientRect().top;
      for (const row of list.querySelectorAll<HTMLElement>("article")) {
        const rect = row.getBoundingClientRect();
        if (rect.bottom <= edge + 24) continue;
        anchor.current = { row, top: Math.max(edge, rect.top) };
        break;
      }
    }
    setLayout(next);
    try { localStorage.setItem(layoutKey, next); } catch { /* keep this view for the open gallery */ }
  };
  useLayoutEffect(() => {
    const spot = anchor.current;
    anchor.current = null;
    const list = spot?.row.closest(".files-scroll");
    if (spot && list) list.scrollTop += spot.row.getBoundingClientRect().top - spot.top;
  }, [layout]);
  const [kind, setKind] = useState<Kind>("");
  const [query, setQuery] = useState("");
  const term = query.trim();
  const { pair, toggle, pick } = useFilePair(thread);
  const filter = pair ? "image" : kind;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return (
    <dialog ref={dialog} className="thread-files" aria-labelledby="files-title" onCancel={e => {
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      if (pair) toggle();
      else onClose();
    }} onClick={e => { if (e.target === dialog.current) onClose(); }}>
      <div className="files-panel">
        <div className="files-head">
          <div className="files-title">
            <IconFolder aria-hidden />
            <div className="files-heading"><h2 id="files-title">Files and images</h2><p>{title}</p></div>
            <div className="files-layout" role="group" aria-label="File layout">
              <button type="button" title="Grid view" aria-label="Grid view" aria-pressed={layout === "grid"} onClick={() => changeLayout("grid")}><IconGrid aria-hidden /></button>
              <button type="button" title="List view" aria-label="List view" aria-pressed={layout === "list"} onClick={() => changeLayout("list")}><IconList aria-hidden /></button>
            </div>
            <button type="button" className="icon-btn" aria-label="Close files" onClick={onClose}><IconClose /></button>
          </div>
          <div className="files-tools">
            <div className="search">
              <IconSearch aria-hidden />
              <input type="search" ref={input} aria-label="Search filenames" aria-keyshortcuts="Control+K Meta+K" placeholder="Search filenames" value={query} onChange={e => setQuery(e.target.value)} />
              {query && <button type="button" aria-label="Clear filename search" onClick={() => { setQuery(""); input.current?.focus(); }}><IconClose aria-hidden /></button>}
            </div>
            {pair ? (
              <span role="status" className="pair-prompt">
                {!pair[0] ? "Choose image A" : !pair[1] ? "Choose image B" : "Remove A or B to change your picks"}
              </span>
            ) : (
              <div className="files-filter" role="group" aria-label="File type">
                {filters.map(([value, label]) => (
                  <button type="button" key={value} aria-pressed={kind === value} onClick={() => setKind(value)}>{label}</button>
                ))}
              </div>
            )}
            <button type="button" className="pair-toggle" onClick={toggle} aria-pressed={!!pair}
              aria-label={pair ? "Cancel image selection" : "Choose images to compare"}>
              {pair ? "Cancel" : <><IconCompare aria-hidden />Compare</>}
            </button>
          </div>
        </div>
        <FileResults key={JSON.stringify([thread, filter, term])} thread={thread} layout={layout} kind={filter}
          term={term} onMessage={onMessage} pair={pair} pick={pick} />
        {pair && <PairTray pair={pair} pick={pick} />}
      </div>
    </dialog>
  );
}

type Search = Pick<Props, "thread" | "onMessage"> & {
  kind: Kind; term: string; layout: Layout; pair: Pair | null; pick: (file: Attachment) => void;
};

// A draft can be uploaded well before it is sent. When it becomes
// visible, keep upload order and deduplicate it against future pages.
function mergeFiles(previous: Attachment[], added: Attachment[]) {
  const unique = new Map(previous.map(a => [a.id, a]));
  for (const file of added) unique.set(file.id, file);
  return Array.from(unique.values()).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

// Each search owns its pagination and its abort signal. Late pages from a
// previous search can never be appended to the new grid.
function FileResults({ thread, kind, term, layout, onMessage, pair, pick }: Search) {
  const match = useSearchPattern(term);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [next, setNext] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState("");
  const [viewing, setViewing] = useState<{ images: Attachment[]; index: number } | null>(null);
  const removed = useRef(new Set<string>());
  const gallery = useRef<HTMLDivElement>(null);
  const reveal = useRef<string | null>(null);
  const [recent, setRecent] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!recent) return;
    const timer = window.setTimeout(() => setRecent(null), 6000);
    return () => window.clearTimeout(timer);
  }, [recent]);
  const messages = useStore(s => s.messages[thread]);
  // Observe both real-time messages and reconnect catch-up. Keep the
  // current page and viewer fixed until the reader asks to see arrivals.
  const [start] = useState(() => ({
    at: messages?.length ? Date.parse(messages[messages.length - 1]!.created_at) : serverNow(),
    known: new Set(messages?.map(m => m.id)),
  }));
  const incoming = useMemo(() => {
    if (!messages || (loading && !cursor)) return [];
    const shown = new Set(files.map(file => file.id));
    return messages.flatMap(message => {
      if (message.deleted || start.known.has(message.id) || Date.parse(message.created_at) < start.at) return [];
      return (message.attachments ?? []).filter(file => !shown.has(file.id) && file.message_id === message.id &&
        (!kind || file.kind === kind) && (!match || match.test(file.filename)));
    }).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  }, [files, messages, start, loading, cursor, kind, match]);

  // There is no reading position to disturb in an empty gallery.
  useEffect(() => {
    if (!files.length && incoming.length) setFiles(incoming);
  }, [files.length, incoming]);

  useLayoutEffect(() => {
    const el = gallery.current;
    const id = reveal.current;
    if (!el || !id) return;
    reveal.current = null;
    const tile = el.querySelector<HTMLElement>(`[data-file-id="${CSS.escape(id)}"] .file-tile`);
    if (!tile) return;
    tile.focus({ preventScroll: true });
    if (id === files[0]?.id) el.scrollTop = 0;
    else tile.scrollIntoView({ block: "center" });
  }, [files]);

  useEffect(() => onMessageRemoved((owner, id) => {
    if (owner !== thread) return;
    removed.current.add(id);
    setFiles(old => old.filter(file => file.message_id !== id));
  }), [thread]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setFailure("");
    const timer = window.setTimeout(async () => {
      try {
        const result = await api.sharedAttachments(thread, { kind, query: term, cursor }, signal);
        if (signal.aborted) return;
        const page = result.attachments.filter(a => a.message_id && !removed.current.has(a.message_id));
        setFiles(old => cursor ? mergeFiles(old, page) : page);
        setNext(result.next_cursor);
      } catch (error) {
        if (signal.aborted) return;
        if (!cursor && error instanceof APIError && (error.status === 0 || error.status >= 500)) {
          const recent = getState().messages[thread] ?? [];
          const local = recent.flatMap(m => m.attachments ?? []).filter(a =>
            (!kind || a.kind === kind) && a.filename.toLowerCase().includes(term.toLowerCase()));
          setFiles(local.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
          setFailure(local.length ? "Showing files from loaded messages only." : "Couldn’t load files.");
        } else setFailure(cursor ? "Couldn’t load earlier files." : "Couldn’t load files.");
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }, term && !cursor && !attempt ? 175 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [thread, kind, term, cursor, attempt]);

  const variants = useMemo(() => layout === "grid" && !match
    ? fileVariants(files.map(file => file.filename)) : undefined, [files, layout, match]);
  const images = useMemo(() => files.filter(a => a.kind === "image"), [files]);
  const full = !!(pair?.[0] && pair[1]);
  let index = 0;
  const days: { at: string; files: Attachment[] }[] = [];
  for (const file of files) {
    const last = days.at(-1);
    if (last && sameDay(file.created_at, last.at)) last.files.push(file);
    else days.push({ at: file.created_at, files: [file] });
  }

  const error = failure && <div className="files-error" role="alert">{failure}<button type="button" className="btn small" onClick={() => setAttempt(n => n + 1)}>Retry</button></div>;
  return (
    <>
      <div className="files-arrivals" aria-live="polite">
        {!viewing && files.length > 0 && incoming.length > 0 && (
          <button type="button" onClick={() => {
            reveal.current = incoming[0]!.id;
            setRecent(new Set(incoming.map(a => a.id)));
            setFiles(old => mergeFiles(old, incoming));
          }}>
            <IconDown aria-hidden />
            {incoming.length} new {incoming.length === 1 ? "file" : "files"}
            {incoming.filter(a => a.thumb_url).slice(0, 2).map(a => <img key={a.id} src={a.thumb_url} alt="" />)}
          </button>
        )}
      </div>
      <div ref={gallery} className="files-scroll" data-layout={layout} data-search-grid={layout === "grid" ? "" : undefined}
        role="region" aria-label="Shared files" tabIndex={0}>
        {!cursor && error}
        {!failure && !loading && !files.length && (
          <div className="empty" role="status">
            <div className="glyph"><IconFolder /></div>
            <h3>{term || kind ? "No matching files" : "No files yet"}</h3>
            <p>{term || kind ? "Try another filename or file type." : "Files you or your agent share in this thread will appear here."}</p>
          </div>
        )}
        {days.map(day => (
          <section key={day.at}>
            <h3>{dayLabel(day.at)} <span title="Files shown">{day.files.length}</span></h3>
            <div className="files-grid">
              {day.files.map(file => {
                const position = file.kind === "image" ? index++ : -1;
                const slot = pair?.[0]?.id === file.id ? "A" : pair?.[1]?.id === file.id ? "B" : undefined;
                const previewable = canPreviewText(file);
                const facts = layout === "list" ? `file-facts-${file.id}` : undefined;
                const content = (
                  <>
                    <span className="file-preview">{file.kind === "image"
                      ? <img draggable={false} loading="lazy" decoding="async" src={file.thumb_url ?? file.url} alt="" />
                      : <><IconFile aria-hidden />{previewable ? <IconBook aria-hidden /> : <IconDownload aria-hidden />}</>}
                      {pair ? <span className="pair-tag" aria-hidden>{slot}</span>
                        : recent?.has(file.id) && <span className="file-new">New</span>}
                    </span>
                    <span className="file-details">
                      <FileName className="file-name" name={file.filename} compact={layout === "grid"} match={match} variant={variants?.get(file.filename)} />
                      {facts && <span id={facts} className="file-facts">
                        <time dateTime={file.created_at} title={fullDateTime(file.created_at)}>{shortTime(file.created_at)}</time>
                        <span>{humanSize(file.size)}</span>
                        {file.kind === "image" && !!file.width && !!file.height && <span>{file.width} × {file.height}</span>}
                      </span>}
                    </span>
                  </>
                );
                return (
                  <article key={file.id} data-file-id={file.id} data-slot={slot} title={file.filename}>
                    {pair ? (
                      <button className="file-tile" data-search-result="" aria-describedby={facts} type="button"
                        aria-label={`${slot ? "Remove" : "Select"} ${file.filename}`} aria-pressed={!!slot}
                        aria-disabled={!slot && full} onClick={() => pick(file)}>
                        {content}
                      </button>
                    ) : file.kind === "image" ? (
                      <button className="file-tile" data-search-result="" aria-describedby={facts} type="button" data-peek={position} aria-label={`Open ${file.filename}`} onClick={() => setViewing({ images, index: position })}>
                        {content}
                      </button>
                    ) : previewable ? (
                      <TextPreviewButton file={file} className="file-tile" data-search-result="" aria-describedby={facts}>
                        {content}
                      </TextPreviewButton>
                    ) : (
                      <a className="file-tile" data-search-result="" aria-describedby={facts} href={file.url} download={file.filename} target="_blank" rel="noopener" aria-label={`Download ${file.filename}`}>
                        {content}
                      </a>
                    )}
                    {!pair && <div className="file-actions">
                      {layout === "grid" && <span className="file-stamp" title={fullDateTime(file.created_at)}>
                        <time dateTime={file.created_at}>{shortTime(file.created_at)}</time>
                        <span>{humanSize(file.size)}</span>
                      </span>}
                      {file.message_id && <button type="button" title="Go to message"
                        aria-label={`Go to message for ${file.filename}`} onClick={() => onMessage(file.message_id!)}>
                        <IconMessage aria-hidden /><span>Message</span>
                      </button>}
                    </div>}
                  </article>
                );
              })}
            </div>
          </section>
        ))}
        {cursor && error}
        {loading && <p role="status" className="files-loading">Loading files…</p>}
        {!loading && !failure && next && <button className="btn block" type="button" onClick={() => setCursor(next)}>Load earlier files</button>}
        {viewing && <ImageViewer items={viewing.images} index={viewing.index} onClose={() => setViewing(null)} />}
      </div>
      {!pair && !viewing && images.length > 0 && <FilePeek gallery={gallery} images={images} />}
    </>
  );
}
