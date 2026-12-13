import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { dragOrigin, listenForDrag } from "../lib/drag";
import { replySource, threadSummary, threadTitle } from "../lib/inbox";
import { messageExcerpt } from "../lib/messageExcerpt";
import { useStore } from "../lib/store";
import { compactTime, sameDay, shortTime, serverNow } from "../lib/time";
import { useRecentMessages } from "../lib/useRecentMessages";
import "./sidebar-preview.css";

type Target = { row: HTMLElement; id: string; keyboard: boolean };

// The link still owns a click, Enter, modified clicks and native drag.
// After a deliberate hold the preview owns release, even on another row.
export function SidebarPreview({ list }: { list: RefObject<HTMLDivElement | null> }) {
  const [target, setTarget] = useState<Target>();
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
      const row = el instanceof Element && el.closest<HTMLElement>("a[data-preview-thread]");
      return row && root.contains(row) ? row : null;
    };
    const show = (row: HTMLElement) => {
      const next = { row, id: row.dataset.previewThread!, keyboard };
      setTarget(previous => previous?.row === row ? previous : next);
    };
    root.addEventListener("pointerdown", down => {
      if (!down.isPrimary) return;
      cancel();
      held = false;
      if (down.button || down.altKey || down.ctrlKey || down.metaKey || down.shiftKey) return;
      const row = find(dragOrigin(down));
      if (!row) return;
      const timer = window.setTimeout(() => {
        if (!root.contains(row)) return cancel();
        held = true;
        if (down.isTrusted) row.setPointerCapture(down.pointerId);
        show(row);
      }, 420);
      const detach = listenForDrag(down, move => {
        if (!held) {
          if (Math.hypot(move.clientX - down.clientX, move.clientY - down.clientY) > 8) cancel();
          return;
        }
        const next = find(document.elementFromPoint(move.clientX, move.clientY));
        if (next) show(next);
      }, cancel, cancel);
      stop = () => { clearTimeout(timer); detach(); };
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
      const row = find(e.target);
      if (!row) return;
      e.preventDefault();
      if (e.repeat || stop) return;
      keyboard = true;
      show(row);
    }, options);
    // Up and Down already move focus through the filtered sidebar.
    root.addEventListener("focusin", e => {
      const row = find(e.target);
      if (keyboard && row) show(row);
    }, options);
    root.addEventListener("focusout", e => { if (keyboard && !find(e.relatedTarget)) cancel(); }, options);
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
  }, [list]);

  return target ? createPortal(<Preview key={target.id} target={target} />, document.body) : null;
}

function Preview({ target: { row, id, keyboard } }: { target: Target }) {
  const panel = useRef<HTMLDivElement>(null);
  const thread = useStore(s => s.threads[id]);
  const question = useStore(s => s.pending.find(q => q.thread_id === id));
  const { messages, state } = useRecentMessages(id, { delay: 90 });
  useLayoutEffect(() => {
    const card = panel.current;
    if (!card) return;
    row.dataset.previewing = "";
    const list = row.parentElement;
    const locate = () => {
      const box = row.getBoundingClientRect();
      const top = Math.max(10, Math.min(box.top - 6, innerHeight - card.offsetHeight - 10));
      card.style.left = box.right + 24 + "px";
      card.style.top = top + "px";
      card.style.setProperty("--row-y", box.top + box.height / 2 - top + "px");
    };
    locate();
    const observer = new ResizeObserver(locate);
    observer.observe(card);
    list?.addEventListener("scroll", locate);
    return () => {
      delete row.dataset.previewing;
      observer.disconnect();
      list?.removeEventListener("scroll", locate);
    };
  }, [row]);
  if (!thread) return null;
  const summary = threadSummary(thread);
  const now = serverNow();
  const activity = thread.activity && Date.parse(thread.activity.expires_at) > now ? thread.activity.text : "";
  return (
    <div ref={panel} className="sidebar-preview" aria-label="Thread preview" role="status">
      <header>
        <strong dir="auto">{threadTitle(thread)}</strong>
        {thread.unread_count > 0 && <span className="unread-count">{thread.unread_count} unread</span>}
      </header>
      {summary && <p dir="auto">{summary}</p>}
      <div className="preview-tail">
        {messages.map(m => (
          <div key={m.id} data-sender={m.sender}>
            <div>
              <bdi>{m.sender === "user" ? replySource(m.origin) : m.sender === "system" ? "System" : thread.agent || "Agent"}</bdi>
              <time dateTime={m.created_at}>
                {sameDay(m.created_at, new Date(now).toISOString()) ? shortTime(m.created_at) : compactTime(m.created_at, now)}
              </time>
            </div>
            <span dir="auto">{messageExcerpt(m)}</span>
          </div>
        ))}
      </div>
      {!messages.length && <p>{state === "loading" ? thread.preview || "Loading messages…" :
        state === "failed" ? "Couldn’t load messages." : "No messages yet"}</p>}
      {(question || activity) && <p className={question ? "preview-question" : "preview-activity"} dir="auto">{question?.prompt || activity}</p>}
      {keyboard && <footer>↑ ↓ Browse · Enter to open · Release Space to close</footer>}
    </div>
  );
}
