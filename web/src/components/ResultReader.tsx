import { useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { api, APIError } from "../lib/api";
import { replySource } from "../lib/inbox";
import { selectedPassage } from "../lib/messageQuote";
import { compactTime, fullDateTime } from "../lib/time";
import type { Message, MessageExcerpt, MessageHit, SavedMessage } from "../lib/types";
import { useSearchPattern } from "../lib/useSearchPattern";
import { useWideLayout } from "../lib/useWideLayout";
import { ActiveComposer } from "./ActiveComposer";
import { BookmarkButton } from "./BookmarkButton";
import { CopyButton, Link, Sheet, Spinner } from "./Common";
import { IconBack, IconBook, IconChevron, IconClose } from "./Icons";
import { messagePath } from "./LinkedMessage";
import { OriginalContent } from "./OriginalMessage";
import { ReaderSwipe } from "./ReaderSwipe";
import "./result-reader.css";

type Hit = MessageHit | SavedMessage;

// Keep selection by ID while a new save can move every row. A filtered
// or removed result must close the reader, even during a pending fetch.
export function useResultReader(messages: Hit[]) {
  const [id, select] = useState<string>();
  const list = useRef<HTMLUListElement>(null);
  const wide = useWideLayout("reader");
  const index = id ? messages.findIndex(m => m.id === id) : -1;
  const current = messages[index];
  const split = !!current && wide;
  const links = () => list.current?.querySelectorAll<HTMLElement>(".saved-entry");
  const returning = useRef<HTMLElement | null>(null);
  const close = () => {
    returning.current = links()?.[index] ?? null;
    select(undefined);
  };
  useEffect(() => {
    // After the sheet unlocks the page, restore the exact link in this
    // commit. A later frame could steal focus from a new key press.
    const row = returning.current;
    returning.current = null;
    if (!id && row?.isConnected) {
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "nearest" });
    }
  }, [id]);
  useLayoutEffect(() => {
    if (id && index < 0) select(undefined);
    if (split) links()?.[index]?.scrollIntoView({ block: "nearest" });
  }, [id, index, split]);
  const open = () => {
    if (current) return close();
    const rows = links();
    if (!rows) return;
    const top = list.current?.closest(".page")?.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0;
    const first = Array.from(rows).findIndex(row => row.getBoundingClientRect().bottom > top + 8);
    const start = first < 0 ? messages.length - 1 : first;
    if (wide) rows[start]?.focus({ preventScroll: true });
    select(messages[start]?.id);
  };
  const button = messages.length > 0 && (
    <button className="result-read" type="button" title="Read messages here (Space)" aria-label="Read results"
      aria-pressed={wide ? split : undefined} aria-haspopup={wide ? undefined : "dialog"} onClick={open}>
      <IconBook aria-hidden /><span>Read</span>
    </button>
  );
  return { button, list, split, current, index, select, close };
}

export type Reader = ReturnType<typeof useResultReader>;

export function ResultReader({ reader, messages, term }: { reader: Reader; messages: Hit[]; term: string }) {
  const source = reader.current && "saved_at" in reader.current ? "saved" : "search";
  return <MessageReader {...reader} source={source} messages={messages} term={term} />;
}

type ReaderProps = {
  messages: MessageExcerpt[];
  split?: boolean;
  index: number;
  select: (id: string) => void;
  close: () => void;
} & ({ source: "preview"; cached: Message; newer?: { message: MessageExcerpt; jump: boolean }; term?: never } |
  { source: "search" | "saved"; cached?: never; newer?: never; term: string });

export function MessageReader({ messages, split, index, select, close, source, cached, newer, term = "" }: ReaderProps) {
  const current = messages[index];
  const pagerRef = useRef<HTMLDivElement>(null);
  const [occurrence, setOccurrence] = useState(0);
  useLayoutEffect(() => setOccurrence(0), [current?.id, term]);
  if (!current) return null;
  const heading = current.title || current.agent || "Untitled thread";
  const when = fullDateTime(current.created_at);
  const from = current.sender === "user" ? replySource(current.origin) : current.sender === "system" ? "System" : current.agent || "Agent";
  const path = messagePath(current.thread_id, current.id) + (source === "preview" ? "" : "&from=" + source);
  const arrival = index === messages.length - 1 ? newer : undefined;
  const neighbor = (by: number) => messages[index + by] ?? (by === 1 ? arrival?.message : undefined);
  const move = (by: number) => {
    const next = neighbor(by);
    if (next) select(next.id);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.shiftKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    if (!e.currentTarget.contains(target) || target.closest("dialog, pre, .table-scroll, [data-peek]")) return;
    if (e.key === "Escape" && split) close();
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const by = e.key === "ArrowLeft" ? -1 : 1;
      // The message (including Copy and Save) unmounts when paging.
      // Keep subsequent arrows in this reader on a persistent control.
      if (neighbor(by) && target.closest(".reader-slot")) {
        const buttons = pagerRef.current?.querySelectorAll("button");
        buttons?.[by < 0 ? 0 : 1]?.focus({ preventScroll: true });
      }
      move(by);
    } else return;
    e.preventDefault();
  };
  const pager = (
    <div ref={pagerRef} className="reader-pager">
      <button type="button" className="icon-btn" aria-label="Previous result" aria-disabled={!index} onClick={() => move(-1)}>
        <IconBack aria-hidden />
      </button>
      <span role="status">{index + 1} / {messages.length}</span>
      <button type="button" className="icon-btn" data-arrival={arrival ? "" : undefined}
        aria-label={arrival ? (arrival.jump ? "Jump to latest message" : "Read first new message") : "Next result"}
        aria-disabled={!neighbor(1)} onClick={() => move(1)}>
        {arrival ? (arrival.jump ? "Latest" : "New") : <IconChevron aria-hidden />}
      </button>
    </div>
  );
  const panel = (
    <section className="result-reader" aria-label="Message reader" onKeyDown={keys}>
      <header>
        {split && (source !== "preview" || messages.length > 1 || newer) && pager}
        <div className="result-reader-title" aria-live="polite" aria-atomic="true">
          <h2 title={heading}>{split ? (
            <Link href={path} passage={term} occurrence={occurrence} aria-label="Show in thread" title="Show in thread">
              <bdi>{heading}</bdi><IconChevron aria-hidden />
            </Link>
          ) : <bdi>{heading}</bdi>}</h2>
          <p><bdi>{from}</bdi> · <time dateTime={current.created_at} title={when} aria-label={when}>
            <span>{when}</span><span>{compactTime(current.created_at)}</span>
          </time></p>
        </div>
        <button type="button" className="icon-btn" aria-label="Close reader" onClick={close}><IconClose aria-hidden /></button>
      </header>
      {!split && <ReaderSwipe previous={messages[index - 1]} next={arrival?.jump ? undefined : neighbor(1)} select={select} />}
      <ReaderBody key={current.id} hit={current} cached={cached} term={term} occurrence={occurrence}
        onOccurrence={setOccurrence} beside={split && source === "preview"} />
      {!split && <footer>
        {pager}
        <Link href={path} passage={term} occurrence={occurrence} aria-label="Show in thread">
          <span>Show in thread</span><span>Thread</span><IconChevron aria-hidden />
        </Link>
      </footer>}
    </section>
  );
  return split ? panel : createPortal(
    <Sheet className="reader-sheet" label={source === "preview" ? "Read preview" : "Read results"} onClose={close}>{panel}</Sheet>, document.body,
  );
}

// Fetch only this message. Opening a conversation would also move its
// unread boundary. Keying the body by hit unmounts any nested viewers.
function ReaderBody({ hit, cached, term, occurrence, onOccurrence, beside }: {
  beside?: boolean;
  hit: MessageExcerpt; cached?: Message; term: string; occurrence: number; onOccurrence: (index: number) => void;
}) {
  const slot = useRef<HTMLDivElement>(null);
  const [fetched, setFetched] = useState<Message>();
  const message = cached ?? fetched;
  const [failure, setFailure] = useState<"missing" | "error">();
  const [attempt, retry] = useState(0);
  const pattern = useSearchPattern(term);
  useEffect(() => {
    if (cached) return;
    const controller = new AbortController();
    const { signal } = controller;
    setFailure(undefined);
    // Moving through the list with the arrow keys should skip lookups
    // for rows that only briefly receive focus.
    const timer = setTimeout(() => {
      void api.getMessage(hit.id, signal).then(({ message }) => {
        if (signal.aborted) return;
        if (message.deleted || hit.thread_id !== message.thread_id || hit.id !== message.id) setFailure("missing");
        else setFetched(message);
      }).catch(error => {
        if (!signal.aborted) setFailure(error instanceof APIError && error.status === 404 ? "missing" : "error");
      });
    }, 65);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [hit.id, hit.thread_id, attempt, cached]);

  // Leave the footer in place while fetching. Once the new body has
  // laid out, animate only its window, so a highlighted match is centered
  // against the final height even while the sheet grows.
  useLayoutEffect(() => {
    const frame = slot.current!;
    const panel = frame.parentElement!;
    if (!message || !panel.closest(".reader-sheet")) return;
    const from = panel.style.getPropertyValue("--reader-height");
    const to = frame.offsetHeight + "px";
    panel.style.setProperty("--reader-height", to);
    if (!from || from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timing = { duration: 185, easing: "cubic-bezier(.2,.7,.2,1)" };
    const resize = frame.animate([{ height: from }, { height: to }], timing);
    const content = frame.querySelector(".original-content")!;
    const hold = content.animate([{ minHeight: to }, { minHeight: to }], timing);
    return () => { resize.cancel(); hold.cancel(); };
  }, [message]);

  return (
    <div ref={slot} className="reader-slot">
      {message ? <>
        <OriginalContent message={message} pattern={pattern} occurrence={occurrence} onOccurrence={onOccurrence} />
        <BookmarkButton id={message.id} saved={"saved_at" in hit || message.saved} quiet={!("saved_at" in hit)} />
        {message.body && <CopyButton text={message.body} label="Copy message" className="icon-btn reader-copy" />}
        {beside && message.body && <QuoteInDraft body={message.body} />}
      </> : <div role="status" className="reader-loading" aria-busy={!failure}>
        {!failure && <Spinner />}
        {failure === "missing" && "This message is no longer available."}
        {failure === "error" && <>Couldn’t load this message. <button type="button" className="btn" onClick={() => retry(a => a + 1)}>Retry</button></>}
      </div>}
    </div>
  );
}

// Keep this a plain Markdown quote. The source belongs to another
// conversation and cannot be a linked reply in the active thread.
function QuoteInDraft({ body }: { body: string }) {
  const composer = useContext(ActiveComposer);
  return (
    <button type="button" className="reader-quote" aria-label="Quote in draft"
      title="Quote this message or selected text in the current draft"
      onMouseDown={e => e.preventDefault()} onClick={e => {
        const text = selectedPassage(e.currentTarget) || body;
        window.getSelection()?.removeAllRanges();
        composer?.current?.reuse("> " + text.trimEnd().replace(/\r\n?|\n/g, "\n> ") + "\n\n");
      }}>
      Quote
    </button>
  );
}
