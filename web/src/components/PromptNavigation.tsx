import { memo, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { messageExcerpt } from "../lib/messageExcerpt";
import { reportPreview } from "../lib/reports";
import { restorePlace } from "../lib/threadPlace";
import { dayLabel, shortTime } from "../lib/time";
import type { Message } from "../lib/types";
import { useWideLayout } from "../lib/useWideLayout";
import { sheetsOpen } from "./Common";
import type { ThreadItem } from "./ThreadSearch";
import { moveInSection } from "./ThreadSections";
import "./prompt-navigation.css";

type Props = {
  items: ThreadItem[];
  list: RefObject<HTMLDivElement | null>;
  onJump: (id: string) => void;
};

type Exchange = { prompt: Message; text: string; reply?: Message };

function excerpt(m: Message) {
  const text = messageExcerpt(m);
  return m.format === "markdown" && m.meta.kind !== "relay_report" ? reportPreview(text).preview || text : text;
}

function exchanges(items: ThreadItem[]) {
  const result: Exchange[] = [];
  for (const item of items) {
    if (item.kind !== "message") continue;
    const m = item.m;
    if (m.sender === "user") result.push({ prompt: m, text: excerpt(m) });
    else if (m.sender === "agent" && result.length) result.at(-1)!.reply ??= m;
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
    if (!box || box.matches(":hover, :focus-within")) return;
    const active = box.children[current];
    if (active instanceof HTMLElement) box.scrollTop = active.offsetTop - (box.clientHeight - active.offsetHeight) / 2;
  }, [rows, current]);

  if (rows.length < 4 || !rows[current]) return null;
  const show = (button: HTMLButtonElement | null) => {
    const box = buttons.current;
    if (!box || !button) return setPreview(null);
    const y = button.offsetTop - box.scrollTop + button.offsetHeight / 2;
    setPreview(y < 0 || y > box.clientHeight ? null : { id: button.value, y });
  };
  const jump = (id: string) => {
    const el = list.current;
    if (!el) return;
    keyboard.current = false;
    flushSync(() => { setPreview(null); onJump(id); });
    restorePlace(el, [{ key: "message-" + id, offset: 12 }], true);
  };

  return (
    <nav className="prompt-navigation" aria-label="Jump to your messages">
      <div className="prompt-ticks" ref={buttons}
        onMouseLeave={() => { if (!keyboard.current) show(null); }} onBlur={() => show(null)}
        onPointerMove={e => {
          if (!keyboard.current) return;
          keyboard.current = false;
          show(e.currentTarget.querySelector("button:hover"));
        }}
        onWheel={() => { keyboard.current = false; }}
        onScroll={e => show(e.currentTarget.querySelector(keyboard.current ? "button:focus" : "button:hover"))}
        onKeyDown={e => {
          keyboard.current = true;
          if (e.key === "Escape") { e.preventDefault(); show(null); }
          else moveInSection(buttons.current, e);
        }}>
        {rows.map(({ prompt, text }, i) => (
          <button key={prompt.id} type="button" value={prompt.id} tabIndex={i === current ? 0 : -1}
            aria-current={i === current ? "location" : undefined}
            aria-label={`Message ${i + 1} of ${rows.length}. ${text.slice(0, 160)}`}
            data-preview={index === i ? "" : undefined}
            onMouseEnter={e => { if (!keyboard.current) show(e.currentTarget); }}
            onFocus={e => { keyboard.current = e.currentTarget.matches(":focus-visible"); show(e.currentTarget); }}
            onClick={() => jump(prompt.id)} />
        ))}
      </div>
      {shown && preview && (
        <div className="prompt-preview" aria-hidden style={{ top: preview.y }}>
          <header>
            <strong>{shown.prompt.origin === "token" ? "Terminal" : "You"}</strong>
            <time>{dayLabel(shown.prompt.created_at)} · {shortTime(shown.prompt.created_at)}</time>
            <span>{index + 1} / {rows.length}</span>
          </header>
          <p dir="auto">{shown.text}</p>
          {shown.reply && <p dir="auto">{excerpt(shown.reply)}</p>}
        </div>
      )}
    </nav>
  );
}
