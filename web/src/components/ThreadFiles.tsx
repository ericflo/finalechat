import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSearchShortcut } from "../lib/useSearchShortcut";
import { useSearchPattern } from "../lib/useSearchPattern";
import { highlightMatch } from "./highlightMatch";
import { api, APIError } from "../lib/api";
import { getState, onMessageRemoved } from "../lib/store";
import { dayLabel, fullDateTime, sameDay, shortTime } from "../lib/time";
import type { Attachment } from "../lib/types";
import { humanSize, ImageViewer } from "./Attachments";
import { IconChevron, IconClose, IconDownload, IconFile, IconFolder, IconGrid, IconList, IconSearch } from "./Icons";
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
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return (
    <dialog ref={dialog} className="thread-files" aria-labelledby="files-title" onCancel={e => {
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      onClose();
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
            <div className="files-filter" role="group" aria-label="File type">
              {filters.map(([value, label]) => (
                <button type="button" key={value} aria-pressed={kind === value} onClick={() => setKind(value)}>{label}</button>
              ))}
            </div>
          </div>
        </div>
        <FileResults key={JSON.stringify([thread, kind, term])} thread={thread} layout={layout} kind={kind} term={term} onMessage={onMessage} />
      </div>
    </dialog>
  );
}

type Search = Pick<Props, "thread" | "onMessage"> & { kind: Kind; term: string; layout: Layout };

// Keep the final word and extension visible in narrow grid tiles. In
// list view the entire filename can wrap, including long unbroken names.
function fileName(name: string, layout: Layout, match: RegExp | null) {
  if (layout === "list" || match) return highlightMatch(name, match, layout === "list" ? undefined : { before: 4 });
  const suffix = /(?:^|[ ._-])([^ ._-]{1,8}\.[^ ._-]{1,5})$/u.exec(name)?.[1]
    ?? /[^ ._-]{1,6}\.[^ ._-]{1,5}$/u.exec(name)?.[0];
  if (!suffix || suffix === name) return name;
  return <><span>{name.slice(0, -suffix.length)}</span><span>{suffix}</span></>;
}

// Each search owns its pagination and its abort signal. Late pages from a
// previous search can never be appended to the new grid.
function FileResults({ thread, kind, term, layout, onMessage }: Search) {
  const match = useSearchPattern(term);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [next, setNext] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState("");
  const [viewing, setViewing] = useState<{ images: Attachment[]; index: number } | null>(null);
  const removed = useRef(new Set<string>());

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
        setFiles(old => cursor ? [...old, ...page] : page);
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

  const images = files.filter(a => a.kind === "image");
  let index = 0;
  const days: { at: string; files: Attachment[] }[] = [];
  for (const file of files) {
    const last = days.at(-1);
    if (last && sameDay(file.created_at, last.at)) last.files.push(file);
    else days.push({ at: file.created_at, files: [file] });
  }

  const error = failure && <div className="files-error" role="alert">{failure}<button type="button" className="btn small" onClick={() => setAttempt(n => n + 1)}>Retry</button></div>;
  return (
    <div className="files-scroll" data-layout={layout} role="region" aria-label="Shared files" tabIndex={0}>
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
          <h3>{dayLabel(day.at)}</h3>
          <div className="files-grid">
            {day.files.map(file => {
              const position = file.kind === "image" ? index++ : -1;
              const facts = layout === "list" ? `file-facts-${file.id}` : undefined;
              const content = (
                <>
                  <span className="file-preview">{file.kind === "image"
                    ? <img loading="lazy" decoding="async" src={file.thumb_url ?? file.url} alt="" />
                    : <><IconFile aria-hidden /><IconDownload aria-hidden /></>}</span>
                  <span className="file-details">
                    <bdi className="file-name">{fileName(file.filename, layout, match)}</bdi>
                    {facts && <span id={facts} className="file-facts">
                      <time dateTime={file.created_at} title={fullDateTime(file.created_at)}>{shortTime(file.created_at)}</time>
                      <span>{humanSize(file.size)}</span>
                      {file.kind === "image" && !!file.width && !!file.height && <span>{file.width} × {file.height}</span>}
                    </span>}
                  </span>
                </>
              );
              return (
                <article key={file.id} title={file.filename}>
                  {file.kind === "image" ? (
                    <button className="file-tile" data-search-result="" aria-describedby={facts} type="button" aria-label={`Open ${file.filename}`} onClick={() => setViewing({ images, index: position })}>
                      {content}
                    </button>
                  ) : (
                    <a className="file-tile" data-search-result="" aria-describedby={facts} href={file.url} download={file.filename} target="_blank" rel="noopener" aria-label={`Download ${file.filename}`}>
                      {content}
                    </a>
                  )}
                  <div className="file-actions">
                    {layout === "grid" && <span title={fullDateTime(file.created_at)}>{humanSize(file.size)}</span>}
                    {file.message_id && <button type="button" aria-label={`Go to message for ${file.filename}`} onClick={() => onMessage(file.message_id!)}>
                      Message <IconChevron aria-hidden />
                    </button>}
                  </div>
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
  );
}
