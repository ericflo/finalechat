import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { capturePlace, restorePlace } from "../lib/threadPlace";
import { sameDay, useNow } from "../lib/time";
import { Sheet, sheetsOpen } from "./Common";
import { IconCalendar, IconChevron, IconClose } from "./Icons";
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
  earlier?: () => Promise<void>;
};

export function ThreadDays({ list, items, loading, earlier }: Props) {
  const days = useMemo(() => groupDays(items), [items]);
  const [current, setCurrent] = useState("");
  const [open, setOpen] = useState(false);
  const selected = useRef<HTMLButtonElement>(null);
  const position = useRef<ReturnType<typeof capturePlace>>(null);
  const now = new Date(useNow(60000));

  // Read only the few divider positions needed to identify the date at
  // the top of the viewport. The sheet freezes the reader's selection.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || open || days.length < 2) return;
    const markers = el.querySelectorAll<HTMLElement>("[data-thread-day]");
    const header = document.querySelector(".thread-page .topbar");
    const update = () => {
      if (sheetsOpen) return;
      const top = (header?.getBoundingClientRect().bottom ?? 0) + 48;
      let lo = 0, hi = markers.length;
      while (lo < hi) {
        const middle = (lo + hi) >>> 1;
        if (markers[middle]!.getBoundingClientRect().top <= top) lo = middle + 1;
        else hi = middle;
      }
      setCurrent(days[Math.max(0, lo - 1)]?.at ?? "");
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (header) observer.observe(header);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
    };
  }, [days, list, open]);

  useLayoutEffect(() => {
    if (open) selected.current?.scrollIntoView({ block: "center" });
  }, [open]);

  const day = (current && days.find(d => sameDay(d.at, current))) || days[0];
  if (!day || (days.length < 2 && !earlier && !open)) return null;
  const reading = new Date(day.at);
  const short = reading.toDateString() === now.toDateString() ? "Today" :
    reading.toLocaleDateString(undefined, { month: "short", day: "numeric", year: now.getFullYear() === reading.getFullYear() ? undefined : "numeric" });
  const close = (target?: Day) => {
    setOpen(false);
    const place = position.current;
    position.current = null;
    requestAnimationFrame(() => {
      const el = list.current;
      if (!el) return;
      const marker = target && el.querySelector<HTMLElement>(`[data-thread-day="${CSS.escape(target.at)}"]`);
      if (marker) {
        marker.tabIndex = -1;
        marker.focus({ preventScroll: true });
        marker.scrollIntoView({ block: "start" });
      } else if (place) restorePlace(el, place);
    });
  };

  return (
    <>
      <button type="button" className="jump-day" aria-haspopup="dialog" aria-label={`Jump to day, reading ${short}`}
        title="Jump to day" onClick={() => setOpen(true)}>
        <IconCalendar aria-hidden /><span>{short}</span>
      </button>
      {open && createPortal(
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
        </Sheet>, document.body)}
    </>
  );
}
