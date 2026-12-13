import { Fragment, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { capturePlace, restorePlace } from "../lib/threadPlace";
import { reportPart, reportPreview, reportText } from "../lib/reports";
import { stripANSI } from "../lib/markdown";
import type { Message } from "../lib/types";
import { dayLabel, fullDateTime, sameDay, shortTime, useNow } from "../lib/time";
import { Sheet } from "./Common";
import { IconChevron, IconClose, IconTerminal } from "./Icons";
import type { ThreadItem } from "./ThreadSearch";
import "./thread-index.css";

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
  reading: { at: string; row?: string; days: boolean };
  onClose: (messageId?: string) => void;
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

type Section = "you" | "reports" | "days";

function excerpt(m: Message) {
  // A quoted reply should be recognizable by the words the reader wrote.
  const content = m.sender === "user" ? m.body.replace(/^> [^\n]+\n\n/, "").trim() || m.body
    : reportPreview(reportText(m.body, reportPart(m.meta))).preview;
  return stripANSI(content.slice(0, 640)).trim() || m.attachments?.[0]?.filename || "Attachment";
}

function indexMessages(items: ThreadItem[], anchor?: string) {
  const you: Message[] = [];
  const reports: Message[] = [];
  let current: { you?: string; reports?: string } = {};
  for (const item of items) {
    if (item.kind === "message") {
      if (item.m.sender === "user") you.push(item.m);
      else if (item.m.sender === "agent" && item.m.meta.kind === "relay_report") reports.push(item.m);
    }
    if (anchor === (item.kind === "message" ? "message-" + item.m.id : "question-" + item.q.id)) {
      current = { you: you.at(-1)?.id, reports: reports.at(-1)?.id };
    }
  }
  return { you: you.reverse(), reports: reports.reverse(), current };
}

function move(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const rows = Array.from(event.currentTarget.querySelectorAll("button"));
  const index = rows.indexOf(event.target as HTMLButtonElement);
  const next = event.key === "ArrowDown" ? rows[index + 1] : event.key === "ArrowUp" ? rows[index - 1]
    : event.key === "Home" ? rows[0] : event.key === "End" ? rows.at(-1) : undefined;
  if (!next) return;
  event.preventDefault();
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest" });
}

export function ThreadIndex({ list, items, reading, loading, earlier, onClose }: Props) {
  const days = useMemo(() => groupDays(items), [items]);
  const { you, reports, current } = useMemo(() => indexMessages(items, reading.row), [items, reading.row]);
  const sections: [Section, string, number][] = [
    ["you", "Your messages", you.length], ["reports", "Reports", reports.length], ["days", "Days", days.length],
  ];
  const [chosen, setChosen] = useState<Section>(reading.days ? "days" : you.length ? "you" : reports.length ? "reports" : "days");
  const section = sections.some(([key, , n]) => key === chosen && n) ? chosen : "days";
  const rows = section === "you" ? you : reports;
  const activeId = section === "you" ? current.you : current.reports;
  const excerpts = useMemo(() => section === "days" ? [] : rows.map(excerpt), [section, rows]);
  const selected = useRef<HTMLButtonElement>(null);
  const entries = useRef<HTMLDivElement>(null);
  const position = useRef<ReturnType<typeof capturePlace>>(null);
  const now = new Date(useNow(60000));
  const day = days.find(d => sameDay(d.at, reading.at)) ?? days[0];

  // Center the reading position, then line up a full row beneath
  // the sticky date. Loading another page must leave the list alone.
  useLayoutEffect(() => {
    const row = selected.current;
    const box = row?.parentElement;
    if (!row || !box) return;
    const dateHeight = section === "days" ? 0 : box.firstElementChild?.clientHeight ?? 0;
    const center = row.offsetTop - (box.clientHeight - row.clientHeight - dateHeight) / 2;
    let first: HTMLElement = row;
    while (first.previousElementSibling instanceof HTMLElement && first.previousElementSibling.offsetTop >= center) {
      first = first.previousElementSibling;
    }
    box.scrollTop = first.offsetTop - (first.tagName === "BUTTON" ? dateHeight : 0);
  }, [section]);

  const close = (target?: Day | Message) => {
    onClose(target && "id" in target ? target.id : undefined);
    const place = position.current;
    position.current = null;
    requestAnimationFrame(() => {
      const el = list.current;
      if (!el) return;
      if (target && "id" in target) {
        if (!restorePlace(el, [{ key: "message-" + target.id, offset: 12 }], true) && place) restorePlace(el, place);
        return;
      }
      const marker = target && el.querySelector<HTMLElement>(`[data-thread-day="${CSS.escape(target.at)}"]`);
      if (marker) {
        if (marker.tagName !== "BUTTON") marker.tabIndex = -1;
        marker.focus({ preventScroll: true });
        marker.scrollIntoView({ block: "start" });
      } else if (place) restorePlace(el, place);
    });
  };

  return createPortal(
    <Sheet className="thread-index" label="Jump to" onClose={() => close()}>
      <div className="sheet-title">
        Jump to
        <button type="button" className="icon-btn" aria-label="Close index" onClick={() => close()}><IconClose /></button>
      </div>
      {(you.length > 0 || reports.length > 0) && (
        <div className="index-sections" role="group" aria-label="Jump by" onKeyDown={e => {
          if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            (selected.current ?? entries.current?.querySelector("button"))?.focus();
          } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            const buttons = Array.from(e.currentTarget.querySelectorAll("button"));
            const at = buttons.indexOf(e.target as HTMLButtonElement);
            const next = buttons[(at + buttons.length + (e.key === "ArrowLeft" ? -1 : 1)) % buttons.length];
            next?.focus();
            next?.click();
          }
        }}>
          {sections.map(([key, title, n]) => n > 0 && (
            <button type="button" key={key} aria-pressed={key === section} onClick={() => setChosen(key)}>
              {title} <span>{n}</span>
            </button>
          ))}
        </div>
      )}
      {section !== "days" ? (
        <div ref={entries} className="index-messages" key={section} onKeyDown={move}>
          {rows.map((m, i) => {
            const active = m.id === activeId;
            return (
              <Fragment key={m.id}>
                {(!i || !sameDay(m.created_at, rows[i - 1]!.created_at)) && (
                  <div className="index-day">{dayLabel(m.created_at, now)}</div>
                )}
                <button type="button" ref={active ? selected : undefined} aria-current={active || undefined}
                  onClick={() => close(m)}>
                  <time dateTime={m.created_at} title={fullDateTime(m.created_at)}>{shortTime(m.created_at)}</time>
                  <span dir="auto">{m.origin === "token" && m.sender === "user" && <IconTerminal aria-label="Terminal" />}{excerpts[i]}</span>
                  <IconChevron aria-hidden />
                </button>
              </Fragment>
            );
          })}
        </div>
      ) : (
        <div ref={entries} className="day-list" onKeyDown={move}>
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
      )}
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
