import { Fragment, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal, flushSync } from "react-dom";
import { capturePlace, restorePlace } from "../lib/threadPlace";
import { messageExcerpt } from "../lib/messageExcerpt";
import { reportDuration, reportMidTurn, reportPart } from "../lib/reports";
import type { Message } from "../lib/types";
import { dayLabel, fullDateTime, sameDay, shortTime, useNow } from "../lib/time";
import { Sheet } from "./Common";
import { exchanges, replyLabel } from "./exchanges";
import { IconBolt, IconChevron, IconClose, IconTerminal } from "./Icons";
import { moveInSection, ThreadSections, useSectionScroll } from "./ThreadSections";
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

type Source = "you" | "reports" | "important";
type Section = Source | "days";

function indexMessages(items: ThreadItem[], anchor?: string) {
  const you: Message[] = [];
  const reports: Message[] = [];
  const finals: Message[] = [];
  const important: Message[] = [];
  let current: Partial<Record<Source | "finals", string>> = {};
  for (const item of items) {
    if (item.kind === "message") {
      if (item.m.importance === "important") important.push(item.m);
      if (item.m.sender === "user") you.push(item.m);
      else if (item.m.sender === "agent" && item.m.meta.kind === "relay_report") {
        reports.push(item.m);
        if (!reportMidTurn(item.m.meta)) finals.push(item.m);
      }
    }
    if (anchor === (item.kind === "message" ? "message-" + item.m.id : "question-" + item.q.id)) {
      current = { you: you.at(-1)?.id, reports: reports.at(-1)?.id, finals: finals.at(-1)?.id, important: important.at(-1)?.id };
    }
  }
  return { groups: { you: you.reverse(), reports: reports.reverse(), finals: finals.reverse(), important: important.reverse() }, current };
}

function FinalLabel({ m, filtered }: { m: Message; filtered: boolean }) {
  if (reportMidTurn(m.meta)) return null;
  if (m.meta.interrupted === true) return <small>Stopped</small>;
  const part = reportPart(m.meta);
  if (part) return <small>Part {part.part}/{part.parts}</small>;
  if (!filtered) return <small>Final</small>;
  const duration = reportDuration(m.meta);
  return duration ? <small title="Turn duration">{duration}</small> : null;
}

export function ThreadIndex({ list, items, reading, loading, earlier, onClose }: Props) {
  const days = useMemo(() => groupDays(items), [items]);
  const { groups, current } = useMemo(() => indexMessages(items, reading.row), [items, reading.row]);
  const sections: [Section, string, number][] = [
    ["you", "Your messages", groups.you.length], ["reports", "Reports", groups.reports.length],
    ["important", "Important", groups.important.length], ["days", "Days", days.length],
  ];
  const first = sections.find(([, , count]) => count > 0)?.[0] ?? "days";
  const [chosen, setChosen] = useState<Section>(reading.days ? "days" : first);
  const [finalOnly, setFinalOnly] = useState(false);
  const [replies, setReplies] = useState(false);
  const section = sections.some(([key, , n]) => key === chosen && n) ? chosen : "days";
  const mixed = section === "reports" && groups.finals.length > 0 && groups.finals.length < groups.reports.length;
  const view = mixed && finalOnly ? "finals" : section;
  const rows = view === "days" ? undefined : groups[view];
  const activeId = view === "days" ? undefined : current[view];
  const pairs = useMemo(() => section === "you"
    ? new Map(exchanges(items).map(row => [row.prompt.id, row])) : undefined, [items, section]);
  const hasReplies = pairs && groups.you.some(m => pairs.get(m.id)?.reply);
  const excerpts = useMemo(() => rows?.map(m => pairs?.get(m.id)?.text ?? messageExcerpt(m)) ?? [], [rows, pairs]);
  const entries = useRef<HTMLDivElement>(null);
  const position = useRef<ReturnType<typeof capturePlace>>(null);
  const now = new Date(useNow(60000));
  const day = days.find(d => sameDay(d.at, reading.at)) ?? days[0];

  useSectionScroll(entries, view);

  // Keep the prompt in place even when the reader has scrolled away
  // from the current exchange before expanding the answers.
  const toggleReplies = (checked: boolean) => {
    const box = entries.current;
    if (!box) return;
    const top = box.scrollTop + (box.firstElementChild?.clientHeight ?? 0);
    const active = box.querySelector<HTMLButtonElement>("button[aria-current]");
    const anchor = active && active.offsetTop >= top && active.offsetTop + active.offsetHeight <= box.scrollTop + box.clientHeight
      ? active : Array.from(box.querySelectorAll<HTMLButtonElement>("button:not(.index-reply)")).find(b => b.offsetTop >= top);
    const offset = anchor && anchor.offsetTop - box.scrollTop;
    flushSync(() => setReplies(checked));
    if (anchor && offset !== undefined) box.scrollTop = anchor.offsetTop - offset;
  };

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
      {first !== "days" && (
        <ThreadSections label="Jump by" current={section} choices={sections} onChange={setChosen} list={entries} />
      )}
      {rows ? (
        <div ref={entries} className="index-messages" key={view} data-finals={view === "finals" || undefined}
          onKeyDown={e => moveInSection(entries.current, e)}>
          {rows.map((m, i) => {
            const active = m.id === activeId;
            const reply = replies && pairs?.get(m.id)?.reply;
            return (
              <Fragment key={m.id}>
                {(!i || !sameDay(m.created_at, rows[i - 1]!.created_at)) && (
                  <div className="index-day">{dayLabel(m.created_at, now)}</div>
                )}
                <button type="button" aria-current={active || undefined} data-paired={reply ? "" : undefined}
                  onClick={() => close(m)}>
                  <div>
                    <time dateTime={m.created_at} title={fullDateTime(m.created_at)}>{shortTime(m.created_at)}</time>
                    {mixed && <FinalLabel m={m} filtered={finalOnly} />}
                  </div>
                  <span dir="auto">
                    {m.importance === "important" && <IconBolt className="important-mark" aria-label="Important" />}
                    {m.origin === "token" && m.sender === "user" && <IconTerminal aria-label="Terminal" />}
                    {excerpts[i]}
                  </span>
                  <IconChevron aria-hidden />
                </button>
                {reply && (
                  <button type="button" className="index-reply" onClick={() => close(reply)}>
                    <div>
                      <small>{replyLabel(reply)}</small>
                      <time dateTime={reply.created_at} title={fullDateTime(reply.created_at)}>
                        {sameDay(m.created_at, reply.created_at) ? shortTime(reply.created_at)
                          : new Date(reply.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                      </time>
                    </div>
                    <span dir="auto">
                      {reply.importance === "important" && <IconBolt className="important-mark" aria-label="Important" />}
                      {messageExcerpt(reply)}
                    </span>
                    <IconChevron aria-hidden />
                  </button>
                )}
              </Fragment>
            );
          })}
        </div>
      ) : (
        <div ref={entries} className="day-list" onKeyDown={e => moveInSection(entries.current, e)}>
          {days.slice().reverse().map(d => {
            const date = new Date(d.at);
            const active = d === day;
            const today = date.toDateString() === now.toDateString();
            const weekday = date.toLocaleDateString(undefined, { weekday: "long" });
            const title = today ? "Today" : date.getFullYear() === now.getFullYear() ? weekday : `${weekday}, ${date.getFullYear()}`;
            return (
              <button key={d.at} type="button" aria-current={active ? "date" : undefined}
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
        {hasReplies ? (
          <label className="index-option">
            <input type="checkbox" checked={replies} onChange={e => toggleReplies(e.target.checked)} />
            Show replies
          </label>
        ) : mixed ? (
          <label className="index-option">
            <input type="checkbox" checked={finalOnly} onChange={e => setFinalOnly(e.target.checked)} />
            Final only · {groups.finals.length}
          </label>
        ) : <span role="status">{items.length} loaded · {days.length} {days.length === 1 ? "day" : "days"}</span>}
        {earlier && <button type="button" className="btn small" disabled={loading} onClick={() => {
          if (!position.current && list.current) position.current = capturePlace(list.current);
          void earlier();
        }}>{loading ? "Loading…" : "Load earlier"}</button>}
      </div>
    </Sheet>, document.body
  );
}
