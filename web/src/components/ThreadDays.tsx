import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import { capturePlace, restorePlace } from "../lib/threadPlace";
import { sameDay, useNow } from "../lib/time";
import { Sheet } from "./Common";
import { IconChevron, IconClose } from "./Icons";
import type { ThreadItem } from "./ThreadSearch";
import "./thread-days.css";

type Day = { at: string; messages: number; questions: number };

function groupDays(items: ThreadItem[]) {
  const days: Day[] = [];
  for (const item of items) {
    let day = days.at(-1);
    if (!day || !sameDay(day.at, item.at)) {
      day = { at: item.at, messages: 0, questions: 0 };
      days.push(day);
    }
    if (item.kind === "question") day.questions++;
    else day.messages++;
  }
  return days;
}

function counts(day: Day) {
  return [
    day.messages && `${day.messages} message${day.messages === 1 ? "" : "s"}`,
    day.questions && `${day.questions} question${day.questions === 1 ? "" : "s"}`,
  ].filter(Boolean).join(" · ");
}

type Props = {
  list: RefObject<HTMLDivElement | null>;
  items: ThreadItem[];
  loading: boolean;
  reading: string;
  onClose: () => void;
  earlier?: () => Promise<void>;
};

// Read the dividers only when the reader asks for the day list. A sheet
// pins the body, so use the header height even when it has moved offscreen.
export function readingDay(list: HTMLElement | null) {
  const markers = list?.querySelectorAll<HTMLElement>("[data-thread-day]");
  if (!markers?.length) return;
  const top = (document.querySelector(".thread-page .topbar")?.getBoundingClientRect().height ?? 0) + 48;
  let lo = 0, hi = markers.length;
  while (lo < hi) {
    const middle = (lo + hi) >>> 1;
    if (markers[middle]!.getBoundingClientRect().top <= top) lo = middle + 1;
    else hi = middle;
  }
  return markers[Math.max(0, lo - 1)]?.dataset.threadDay;
}

export function ThreadDays({ list, items, reading, loading, earlier, onClose }: Props) {
  const days = useMemo(() => groupDays(items), [items]);
  const selected = useRef<HTMLButtonElement>(null);
  const position = useRef<ReturnType<typeof capturePlace>>(null);
  const now = new Date(useNow(60000));
  const day = days.find(d => sameDay(d.at, reading)) ?? days[0];

  useLayoutEffect(() => { selected.current?.scrollIntoView({ block: "center" }); }, []);

  const close = (target?: Day) => {
    onClose();
    const place = position.current;
    position.current = null;
    requestAnimationFrame(() => {
      const el = list.current;
      if (!el) return;
      const marker = target && el.querySelector<HTMLElement>(`[data-thread-day="${CSS.escape(target.at)}"]`);
      if (marker) {
        if (marker.tagName !== "BUTTON") marker.tabIndex = -1;
        marker.focus({ preventScroll: true });
        marker.scrollIntoView({ block: "start" });
      } else if (place) restorePlace(el, place);
    });
  };

  return createPortal(
    <Sheet className="thread-days" label="Jump to day" onClose={() => close()}>
      <div className="sheet-title">
        Jump to day
        <button type="button" className="icon-btn" aria-label="Close day list" onClick={() => close()}><IconClose /></button>
      </div>
      <div className="day-list">
        {days.slice().reverse().map(d => {
          const date = new Date(d.at);
          const active = d === day;
          const today = date.toDateString() === now.toDateString();
          const weekday = date.toLocaleDateString(undefined, { weekday: "long" });
          const title = today ? "Today" : date.getFullYear() === now.getFullYear() ? weekday : `${weekday}, ${date.getFullYear()}`;
          return (
            <button key={d.at} type="button" ref={active ? selected : undefined} aria-current={active ? "date" : undefined}
              onClick={() => close(d)}>
              <time dateTime={d.at}>
                <span>{date.toLocaleDateString(undefined, { month: "short" })}</span>
                {date.getDate()}
              </time>
              <span className="day-description">
                <strong>{title}</strong>
                <span>{counts(d)}</span>
              </span>
              {active ? <span className="day-current">Reading</span> : <IconChevron aria-hidden />}
            </button>
          );
        })}
      </div>
      <div className="day-footer">
        <span role="status">{items.length} loaded · {days.length} {days.length === 1 ? "day" : "days"}</span>
        {earlier && <button type="button" className="btn small" disabled={loading} onClick={() => {
          if (!position.current && list.current) position.current = capturePlace(list.current);
          void earlier();
        }}>{loading ? "Loading…" : "Load earlier"}</button>}
      </div>
    </Sheet>, document.body
  );
}
