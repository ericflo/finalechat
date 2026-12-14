import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { messageExcerpt } from "../lib/messageExcerpt";
import { reportDuration, reportMidTurn, reportPart } from "../lib/reports";
import { dayLabel, shortTime } from "../lib/time";
import type { Message } from "../lib/types";
import { useWideLayout } from "../lib/useWideLayout";
import { sheetsOpen } from "./Common";
import { IconBolt, IconChevron } from "./Icons";
import type { ThreadItem } from "./ThreadSearch";
import { moveInSection } from "./ThreadSections";
import "./prompt-navigation.css";

type Props = {
  items: ThreadItem[];
  list: RefObject<HTMLDivElement | null>;
  onJump: (id: string) => void;
};

export type Exchange = { prompt: Message; text: string; reply?: Message; important: boolean };

function progress(m: Message) {
  return m.meta.kind === "relay_report" && reportMidTurn(m.meta);
}

export function exchanges(items: ThreadItem[]) {
  const result: Exchange[] = [];
  for (const item of items) {
    if (item.kind !== "message") continue;
    const m = item.m;
    if (m.sender === "user") {
      result.push({ prompt: m, text: messageExcerpt(m), important: m.importance === "important" });
      continue;
    }
    const row = result.at(-1);
    if (m.sender !== "agent" || !row) continue;
    // Use the newest progress update until the first answer. A split
    // report should still open with the beginning of its first part.
    if (!row.reply || (progress(row.reply) && (reportPart(m.meta)?.part ?? 1) === 1)) row.reply = m;
    if (m.importance === "important") row.important = true;
  }
  return result;
}

export const PromptNavigation = memo(function PromptNavigation(props: Props) {
  const wide = useWideLayout("margin");
  return wide ? <PromptList {...props} /> : null;
});

function PromptList({ items, list, onJump }: Props) {
  const rows = useMemo(() => exchanges(items), [items]);
  const buttons = useRef<HTMLDivElement>(null);
  // Scrolling the ticks with Home or the arrows can trigger mouseenter
  // underneath a stationary mouse. Only real pointer motion takes over.
  const keyboard = useRef(false);
  const pointer = useRef({ x: 0, towardPreview: 0 });
  const crossing = useRef<number>(undefined);
  useLayoutEffect(() => () => clearTimeout(crossing.current), []);
  const [current, setCurrent] = useState(-1);
  const [preview, setPreview] = useState<{ id: string; y: number } | null>(null);
  const index = preview ? rows.findIndex(row => row.prompt.id === preview.id) : -1;
  const shown = rows[index];

  // The transcript can be hundreds of messages long. Find the last
  // prompt above the reading line without measuring every row on scroll.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || rows.length < 4) return;
    const header = el.closest(".thread-page")?.querySelector(".topbar");
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (sheetsOpen) return;
      if (el.clientHeight < window.innerHeight) return setCurrent(-1);
      const end = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      if (end) return setCurrent(rows.length - 1);
      const top = (header?.getBoundingClientRect().height ?? 0) + 36;
      let lo = 0, hi = rows.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const entry = document.getElementById("message-" + rows[mid]!.prompt.id);
        if (entry && entry.getBoundingClientRect().top <= top) lo = mid + 1;
        else hi = mid;
      }
      setCurrent(Math.max(0, lo - 1));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
    };
  }, [rows, list]);

  // Keep the active tick in reach. While browsing older prompts the
  // reader owns this scroll position, even when another reply arrives.
  useLayoutEffect(() => {
    const box = buttons.current;
    if (!box || box.parentElement?.matches(":hover, :focus-within")) return;
    const active = box.children[current];
    if (active instanceof HTMLElement) box.scrollTop = active.offsetTop - (box.clientHeight - active.offsetHeight) / 2;
  }, [rows, current]);

  if (rows.length < 4 || !rows[current]) return null;
  const show = (button: HTMLButtonElement | null) => {
    clearTimeout(crossing.current);
    const box = buttons.current;
    if (!box || !button) return setPreview(null);
    const y = button.offsetTop - box.scrollTop + button.offsetHeight / 2;
    setPreview(y < 0 || y > box.clientHeight ? null : { id: button.value, y });
  };
  const jump = (id: string) => {
    keyboard.current = false;
    show(null);
    onJump(id);
  };

  return (
    <nav className="prompt-navigation" aria-label="Jump to your messages"
      onMouseLeave={() => { if (!keyboard.current) show(null); }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) show(null); }}>
      <div className="prompt-ticks" ref={buttons}
        onPointerMove={e => {
          // WebKit rounds some slow diagonal steps to the same x.
          const last = pointer.current;
          if (e.clientX !== last.x) last.towardPreview = e.clientX < last.x ? e.timeStamp + 100 : 0;
          last.x = e.clientX;
          keyboard.current = false;
          // Crossing the rounded corners can hit the strip between
          // buttons. Clear a pending switch there as well.
          const target = e.target;
          clearTimeout(crossing.current);
          if (!(target instanceof HTMLButtonElement) || preview?.id === target.value) return;
          // A diagonal path to the answer can cross another tick.
          // Vertical scrubbing stays immediate. Only defer a change
          // while the pointer travels toward the open preview.
          if (preview && last.towardPreview > e.timeStamp) crossing.current = window.setTimeout(() => show(target), 120);
          else show(target);
        }}
        onPointerLeave={() => { pointer.current = { x: 0, towardPreview: 0 }; clearTimeout(crossing.current); }}
        onWheel={() => { keyboard.current = false; }}
        onScroll={e => show(e.currentTarget.querySelector(keyboard.current ? "button:focus" : "button:hover"))}
        onKeyDown={e => {
          keyboard.current = true;
          if (e.key === "Escape") { e.preventDefault(); show(null); }
          else moveInSection(buttons.current, e);
        }}>
        {rows.map(({ prompt, text, important, reply }, i) => (
          <button key={prompt.id} type="button" value={prompt.id} tabIndex={i === current ? 0 : -1}
            aria-current={i === current ? "location" : undefined}
            aria-label={`Message ${i + 1} of ${rows.length}. ${important ? "Important. " : ""}${text.slice(0, 160)}`}
            aria-keyshortcuts={reply ? "Shift+Enter" : undefined}
            aria-description={reply ? "Shift and Enter jumps to the reply." : undefined}
            data-important={important || undefined}
            data-preview={index === i ? "" : undefined}
            onFocus={e => { keyboard.current = e.currentTarget.matches(":focus-visible"); show(e.currentTarget); }}
            onKeyDown={e => {
              if (reply && e.key === "Enter" && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
                e.preventDefault();
                jump(reply.id);
              }
            }}
            onClick={() => jump(prompt.id)} />
        ))}
      </div>
      {shown && preview && (
        <div className="prompt-preview" style={{ top: preview.y }} onMouseEnter={() => { keyboard.current = false; }}>
          <ExchangeText shown={shown} index={index} count={rows.length} onJump={jump} />
        </div>
      )}
    </nav>
  );
}

export function ExchangeText({ shown, index, count, onJump }: {
  shown: Exchange; index: number; count: number; onJump?: (id: string) => void;
}) {
  const reply = shown.reply;
  const report = reply?.meta.kind === "relay_report" ? reply : undefined;
  const duration = report && reportDuration(report.meta);
  const line = (message: Message, content: ReactNode) => {
    if (!onJump) return <p dir="auto">{content}</p>;
    const prompt = message === shown.prompt;
    return (
      <button type="button" tabIndex={-1} title={prompt ? "Jump to message (Enter)" : "Jump to reply (Shift+Enter)"}
        onMouseDown={e => e.preventDefault()} onClick={() => onJump(message.id)}>
        <span dir="auto">{content}</span>
        <IconChevron aria-hidden />
      </button>
    );
  };
  return (
    <>
      <header>
        {shown.important && <IconBolt aria-label="Important" />}
        <strong>{shown.prompt.origin === "token" ? "Terminal" : "You"}</strong>
        <time>{dayLabel(shown.prompt.created_at)} · {shortTime(shown.prompt.created_at)}</time>
        <span>{index + 1} / {count}</span>
      </header>
      {line(shown.prompt, shown.text)}
      {reply && line(reply, <>
        {report && <bdi>{report.meta.interrupted === true ? "Stopped" : progress(report) ? "Progress" : "Final"}
          {duration && ` · ${duration}`}</bdi>}
        {messageExcerpt(reply)}
      </>)}
    </>
  );
}
