import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { besideRow } from "../lib/besideRow";
import { dragOrigin, listenForDrag } from "../lib/drag";
import { replySource, threadSummary, threadTitle } from "../lib/inbox";
import { messageExcerpt } from "../lib/messageExcerpt";
import { onMessageRemoved, useStore } from "../lib/store";
import { compactTime, sameDay, shortTime, serverNow } from "../lib/time";
import { useLiveActivity } from "../lib/activity";
import { previewArrival, usePreviewRows, useRecentMessages } from "../lib/useRecentMessages";
import type { Attachment, Message, Thread } from "../lib/types";
import { ImageViewer } from "./Attachments";
import { ImagePeek, peekStep } from "./FilePeek";
import { MessageReader } from "./ResultReader";
import { IconFile } from "./Icons";
import "./thread-preview.css";

type OpenImage = (items: Attachment[], index: number) => void;
type Slide = { x: number; y: number; offset: number };
type Target = { row: HTMLElement; id: string; slide?: Slide; open: OpenImage };

// The link still owns a click, Enter, modified clicks and native drag.
// After a deliberate hold the preview owns release, even on another row.
export function ThreadPreview({ list, inbox = false }: { list: RefObject<HTMLDivElement | null>; inbox?: boolean }) {
  const [target, setTarget] = useState<Target>();
  const [viewing, setViewing] = useState<{ items: Attachment[]; index: number }>();
  useLayoutEffect(() => {
    const root = list.current!;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let stop: (() => void) | undefined;
    let keyboard = false;
    let held = false;
    const cancel = () => {
      stop?.();
      stop = undefined;
      keyboard = false;
      setTarget(undefined);
    };
    const find = (el: EventTarget | null) => {
      const row = el instanceof Element && el.closest<HTMLElement>("[data-preview-thread]");
      return row && root.contains(row) ? row : null;
    };
    const link = (el: EventTarget | null) => el instanceof HTMLAnchorElement ? find(el) : null;
    const open: OpenImage = (items, index) => {
      cancel();
      setViewing({ items, index });
    };
    const show = (row: HTMLElement, slide?: Slide) => {
      const next = { row, id: row.dataset.previewThread!, slide, open };
      setTarget(previous => previous?.row === row && previous.slide?.offset === slide?.offset ? previous : next);
    };
    root.addEventListener("pointerdown", down => {
      if (!down.isPrimary) return;
      cancel();
      held = false;
      if (down.button || down.altKey || down.ctrlKey || down.metaKey || down.shiftKey) return;
      const origin = dragOrigin(down);
      const row = find(origin);
      if (!row) return;
      // In the inbox, holding the rest of the row selects multiple threads.
      if (inbox && (!origin?.closest(".thread-actions") || row.parentElement?.scrollLeft)) return;
      let current = row;
      let x = down.clientX;
      let y = down.clientY;
      let offset = 0;
      const timer = window.setTimeout(() => {
        if (!root.contains(row)) return cancel();
        held = true;
        if (down.isTrusted) row.setPointerCapture(down.pointerId);
        show(row, { x, y, offset });
      }, 420);
      const detach = listenForDrag(down, move => {
        if (!held) {
          if (Math.hypot(move.clientX - down.clientX, move.clientY - down.clientY) > 8) cancel();
          return;
        }
        // Move between rows until a deliberate horizontal slide locks
        // the current thread. Slide back to the origin to resume browsing.
        const dx = move.clientX - x;
        if (offset || (Math.abs(dx) >= 36 && Math.abs(dx) > Math.abs(move.clientY - y))) {
          const step = Math.round(dx / peekStep);
          if (step === offset) return;
          offset = step;
          show(current, { x, y, offset });
          return;
        }
        const next = find(document.elementFromPoint(move.clientX, move.clientY));
        if (!next || next === current) return;
        current = next;
        x = move.clientX;
        y = move.clientY;
        show(current, { x, y, offset });
      }, cancel, cancel);
      // Before the hold, leave scrolling and the inbox action swipe native.
      const touch = (e: TouchEvent) => { if (held && e.cancelable) e.preventDefault(); };
      if (down.pointerType === "touch") root.addEventListener("touchmove", touch, { passive: false });
      stop = () => {
        clearTimeout(timer);
        root.removeEventListener("touchmove", touch);
        detach();
      };
    }, options);
    root.addEventListener("contextmenu", e => { if (stop) e.preventDefault(); }, options);
    root.addEventListener("dragstart", e => { if (held) e.preventDefault(); }, options);
    root.addEventListener("scroll", () => { if (!keyboard) cancel(); }, options);
    root.addEventListener("click", e => {
      if (held && e.detail) {
        e.preventDefault();
        e.stopPropagation();
        held = false;
      }
    }, { ...options, capture: true });

    root.addEventListener("keydown", e => {
      if (e.key !== " " || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
      const row = link(e.target);
      if (!row) return;
      e.preventDefault();
      if (e.repeat || stop) return;
      keyboard = true;
      show(row);
    }, options);
    // Up and Down already move focus through the filtered results.
    root.addEventListener("focusin", e => {
      const row = link(e.target);
      if (keyboard && row) show(row);
    }, options);
    root.addEventListener("focusout", e => { if (keyboard && !link(e.relatedTarget)) cancel(); }, options);
    window.addEventListener("keyup", e => { if (keyboard && e.key === " ") cancel(); }, options);
    window.addEventListener("keydown", e => {
      if (e.key !== "Escape" || (!keyboard && !stop)) return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }, { ...options, capture: true });
    window.addEventListener("blur", cancel, options);
    window.addEventListener("resize", cancel, options);
    return () => { controller.abort(); stop?.(); };
  }, [list, inbox]);

  if (viewing) return createPortal(<ImageViewer {...viewing} onClose={() => setViewing(undefined)} />, document.body);
  return target ? createPortal(<Preview key={target.id} target={target} inbox={inbox} />, document.body) : null;
}

function Preview({ target, inbox }: { target: Target; inbox: boolean }) {
  const { row, id } = target;
  const panel = useRef<HTMLDivElement>(null);
  const thread = useStore(s => s.threads[id]);
  useLayoutEffect(() => {
    const card = panel.current;
    if (!card) return;
    row.dataset.previewing = "";
    if (!inbox) {
      const detach = besideRow(row, card);
      return () => { delete row.dataset.previewing; detach(); };
    }
    const locate = () => {
      const box = row.getBoundingClientRect();
      // Use the roomier side of the row, leaving the pressed button visible.
      const above = box.top > innerHeight - box.bottom;
      const available = Math.max(box.top, innerHeight - box.bottom) - 22;
      card.dataset.side = above ? "above" : "below";
      card.style.right = Math.max(10, innerWidth - box.right) + "px";
      card.style.maxHeight = Math.max(0, available) + "px";
      card.toggleAttribute("data-short", available < 270);
      card.style.bottom = above ? innerHeight - box.top + 10 + "px" : "";
      card.style.top = above ? "" : box.bottom + 10 + "px";
    };
    locate();
    const observer = new ResizeObserver(locate);
    observer.observe(row);
    window.addEventListener("scroll", locate);
    return () => {
      delete row.dataset.previewing;
      observer.disconnect();
      window.removeEventListener("scroll", locate);
    };
  }, [row, inbox]);
  if (!thread) return null;
  return (
    <div ref={panel} className={`thread-preview ${inbox ? "inbox-preview" : "sidebar-preview"}`} aria-label="Thread preview" role="status">
      <header>
        <strong dir="auto">{threadTitle(thread)}</strong>
        {thread.unread_count > 0 && <span className="unread-count">{thread.unread_count} unread</span>}
      </header>
      <PreviewContent thread={thread} delay={90} target={target} />
      {!target.slide && <footer>↑ ↓ Browse · Enter to open · Release Space to close</footer>}
    </div>
  );
}

// Skimming past a conversation should never fetch original screenshots.
// Leave a file icon in place for a missing or unavailable thumbnail.
function PreviewImage({ file }: { file: Attachment }) {
  const [failed, setFailed] = useState(false);
  return file.thumb_url && !failed ? (
    <img alt={file.filename} src={file.thumb_url} loading="lazy" decoding="async" onError={() => setFailed(true)} />
  ) : <IconFile role="img" aria-label={file.filename} />;
}

// Moving left from the inbox menu starts at the newest image. Moving
// right from the sidebar starts at the first, in the same order as Files.
function HeldImages({ items, target }: { items: Attachment[]; target: Target }) {
  const { slide, open } = target;
  const [selected, setSelected] = useState<string>();
  const last = items.length - 1;
  const index = items.findIndex(item => item.id === selected);
  useLayoutEffect(() => {
    if (slide) return;
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.shiftKey || e.metaKey || e.altKey || e.ctrlKey) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const next = e.key === "ArrowLeft" ? (index < 0 ? last : Math.max(0, index - 1)) : Math.min(last, index + 1);
        setSelected(items[next]?.id);
      } else if (e.key === "Enter" && index >= 0) {
        open(items, index);
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [items, index, last, open, slide]);

  if (slide ? !slide.offset : index < 0) return null;
  const width = innerWidth, height = innerHeight;
  const start = slide ? (slide.offset < 0 ? last : 0) : index;
  const peek = slide ? {
    start, width, height, y: slide.y, x: slide.x + Math.sign(slide.offset) * peekStep,
    index: Math.max(0, Math.min(last, start + slide.offset - Math.sign(slide.offset))),
  } : { index, start, width, height, x: width / 2, y: height - 42, keyboard: true };
  return createPortal(<ImagePeek images={items} peek={peek} />, document.body);
}

function PreviewImages({ items, onOpen, target }: { items: Attachment[]; onOpen?: OpenImage; target?: Target }) {
  const start = Math.max(0, items.length - 4);
  const count = <b>{items.length === 1 ? "1 image" : items.length + " images"}</b>;
  return (
    <div className="preview-images">
      {start && onOpen ? (
        <button type="button" className="preview-all" aria-haspopup="dialog" aria-label={`View all ${items.length} images`}
          onClick={() => onOpen(items, 0)}>{count}<span>View all</span></button>
      ) : target ? (
        <span className="preview-all">{count}<span>{!target.slide ? "← → View" :
          target.slide.x > innerWidth / 2 ? "← Slide" : "Slide →"}</span></span>
      ) : count}
      {target && <HeldImages items={items} target={target} />}
      <div>
        {items.slice(start).map((file, i) => {
          const ratio = (file.thumb_width || file.width || 1) / (file.thumb_height || file.height || 1);
          const style = { aspectRatio: Math.max(.55, Math.min(2, ratio)) };
          const image = <PreviewImage file={file} />;
          return onOpen ? (
            <button type="button" key={file.id} style={style} title={file.filename} aria-haspopup="dialog"
              aria-label={`Open ${file.filename}`} onClick={() => onOpen(items, start + i)}>{image}</button>
          ) : <span key={file.id} style={style}>{image}</span>;
        })}
      </div>
    </div>
  );
}

export function PreviewContent({ thread, delay = 0, onOpen, target, pinnedRevision, reader }: {
  thread: Thread; delay?: number; pinnedRevision?: number; onOpen?: OpenImage; target?: Target;
  reader?: HTMLElement | null;
}) {
  const [reading, read] = useState<{ messages: Message[]; revision: number; id: string; beside: boolean }>();
  const tail = useRef<HTMLDivElement>(null);
  const question = useStore(s => s.pending.find(q => q.thread_id === thread.id));
  const { messages, state, retry } = useRecentMessages(thread.id, { delay, revision: pinnedRevision });
  const images = useMemo(() => messages.flatMap(m => m.attachments?.filter(a => a.kind === "image") ?? []), [messages]);
  const summary = threadSummary(thread);
  const now = serverNow();
  const activity = useLiveActivity(thread.activity)?.text;
  // Closing a wide reader moves the list back into the sidebar. Focus
  // that new copy of the row, unless the user is typing elsewhere.
  const returning = useRef<string | undefined>(undefined);
  const close = () => {
    if (reader?.contains(document.activeElement)) returning.current = reading?.id;
    read(undefined);
  };
  useLayoutEffect(() => {
    if (reading || !returning.current) return;
    const row = tail.current?.querySelector<HTMLButtonElement>(`[data-preview-id="${CSS.escape(returning.current)}"]`)
      ?? tail.current?.querySelector("button");
    returning.current = undefined;
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  }, [reading]);
  const recent = (
    <>
      <div className="preview-tail" ref={tail}>
        {messages.map((m, index) => (
          <div key={m.id} style={{ order: -index }} data-sender={m.sender}>
            <div>
              <bdi>{m.sender === "user" ? replySource(m.origin) : m.sender === "system" ? "System" : thread.agent || "Agent"}</bdi>
              <time dateTime={m.created_at}>
                {sameDay(m.created_at, new Date(now).toISOString()) ? shortTime(m.created_at) : compactTime(m.created_at, now)}
              </time>
            </div>
            {target ? <span dir="auto">{messageExcerpt(m)}</span> : (
              <button className="preview-read" type="button" data-preview-id={m.id} aria-haspopup={reader ? undefined : "dialog"}
                aria-pressed={reader ? reading?.id === m.id : undefined}
                title={reader ? "Read beside conversation" : "Read full message"}
                onClick={() => {
                  if (reader && reading?.id === m.id) close();
                  else read({ messages, revision: (reading?.revision ?? 0) + 1, id: m.id, beside: !!reader });
                }}>
                <span dir="auto">{messageExcerpt(m)}</span>
              </button>
            )}
          </div>
        ))}
      </div>
      {state === "failed" && pinnedRevision !== undefined
        ? <button className="preview-retry" type="button" onClick={retry}>Couldn’t refresh. Retry</button>
        : !messages.length && <p>{state === "loading" ? thread.preview || "Loading messages…" :
          state === "failed" ? "Couldn’t load messages." : "No messages yet"}</p>}
      {!!images.length && <PreviewImages items={images} onOpen={onOpen} target={target} />}
      {(question || activity) && <p className={question ? "preview-question" : "preview-activity"} dir="auto">{question?.prompt || activity}</p>}
    </>
  );
  return (
    <>
      {summary && pinnedRevision === undefined && <p className="preview-summary" dir="auto">{summary}</p>}
      {reading && <PreviewReader key={reading.revision} thread={thread} initial={reading.messages} live={messages} id={reading.id}
        beside={reading.beside} reader={reading.beside ? reader : null}
        select={id => read({ ...reading, id })} close={close} />}
      {reading?.beside && reader ? createPortal(
        <section className="thread-preview pinned-preview" aria-label="Recent messages">{recent}</section>, reader,
      ) : recent}
    </>
  );
}

// Keep the five messages in place while reading. New arrivals continue
// to update the preview underneath. A deletion still takes effect at once.
export function PreviewReader({ thread, initial, live, id, select, close, reader, beside = false, source = "preview" }: {
  thread: Thread; initial: Message[]; live: Message[]; id: string; select: (id: string) => void; close: () => void;
  reader?: HTMLElement | null; beside?: boolean; source?: "preview" | "board";
}) {
  const [messages, setMessages] = usePreviewRows(thread.id, initial);
  const index = messages.findIndex(m => m.id === id);
  const current = messages[index];
  useLayoutEffect(() => {
    if (!reader) return;
    // Capture the visible message before changing the reading column.
    window.dispatchEvent(new Event("finalechat:chat-resize"));
    reader.dataset.open = "";
    if (document.activeElement === document.body || document.activeElement?.closest(".pinned-preview")) {
      reader.querySelector<HTMLElement>(".original-content")?.focus({ preventScroll: true });
    }
    return () => {
      window.dispatchEvent(new Event("finalechat:chat-resize"));
      delete reader.dataset.open;
    };
  }, [reader]);
  useLayoutEffect(() => onMessageRemoved((owner, key) => {
    if (thread.id !== owner) return;
    if (id === key) close();
    else setMessages(rows => rows.filter(m => m.id !== key));
  }), [thread.id, id, close]);
  const { items, newer } = useMemo(() => {
    const excerpt = (m: Message) => ({
      ...m, preview: messageExcerpt(m), title: thread.title, agent: thread.agent,
      filenames: m.attachments?.map(file => file.filename) ?? [],
    });
    const arrival = previewArrival(messages, live);
    return {
      items: messages.map(excerpt),
      newer: arrival && { message: excerpt(arrival.message), jump: arrival.jump },
    };
  }, [messages, live, thread.title, thread.agent]);
  // A resize must never open a modal over a live conversation. Keep the
  // selection while the third column is temporarily too narrow to show.
  if (!current || (beside && !reader)) return null;
  const panel = <MessageReader source={source} split={!!reader} cached={current} messages={items} index={index}
    newer={newer} close={close} select={next => {
      if (next === newer?.message.id) setMessages(live);
      select(next);
    }} />;
  return reader ? createPortal(panel, reader) : panel;
}
