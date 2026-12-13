import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { dayLabel, fullDateTime, sameDay, shortTime } from "../lib/time";
import { Sheet } from "./Common";
import { IconBolt, IconChevron, IconClose, IconFile, IconInfo, IconQuestion, IconTerminal, IconUser } from "./Icons";
import "./thread-matches.css";

const sources = {
  Agent: IconBolt, You: IconUser, Terminal: IconTerminal,
  Report: IconFile, Question: IconQuestion, System: IconInfo,
};

export type ThreadMatch = { id: string; text: string; source: keyof typeof sources; at: string };

export function snippet(text: string, pattern: RegExp, full = false) {
  const match = pattern.exec(text);
  if (!match) return null;
  const clean = (part: string) => part.replace(/\*\*|~~|`+|^#{1,6} /gm, "").replace(/\s+/g, " ");
  // Prefer the start of the matched paragraph, and avoid splitting emoji.
  const end = match.index + match[0].length;
  const left = text.slice(Math.max(0, match.index - 120), match.index);
  const before = Array.from(clean(left.slice(left.lastIndexOf("\n") + 1)));
  const after = Array.from(clean(text.slice(end, end + 300)));
  const lead = full ? 42 : 12;
  const tail = full ? 120 : 72;
  const prefix = before.length > lead ? "…" + before.slice(-lead).join("") : before.join("");
  const suffix = after.slice(0, tail).join("") + (after.length > tail ? "…" : "");
  return <>{prefix}<mark>{match[0]}</mark>{suffix}</>;
}

type Props = {
  matches: ThreadMatch[];
  pattern: RegExp;
  current: number;
  recent: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
};

const pageSize = 30;

export function ThreadMatches({ matches, pattern, current, recent, onClose, onSelect }: Props) {
  // Start on the page containing the selection even deep in a long log.
  const [start, setStart] = useState(() => Math.floor(current / pageSize) * pageSize);
  const lastPage = Math.floor(Math.max(matches.length - 1, 0) / pageSize) * pageSize;
  const first = Math.min(start, lastPage);
  const limit = Math.min(first + pageSize, matches.length);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = list.current;
    const selected = el?.querySelector<HTMLElement>('[aria-current="true"]');
    if (el) el.scrollTop = selected ? selected.offsetTop - (el.clientHeight - selected.offsetHeight) / 2 : 0;
  }, [first]);

  const move = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const rows = Array.from(list.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const index = rows.indexOf(event.target as HTMLButtonElement);
    const target = event.key === "Home" ? rows[0] : event.key === "End" ? rows.at(-1)
      : event.key === "ArrowDown" ? rows[index + 1] : event.key === "ArrowUp" ? rows[index - 1] : null;
    if (!target) return;
    event.preventDefault();
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest" });
  };

  return createPortal(
    <Sheet className="thread-matches" label="Thread matches" onClose={onClose}>
      <div className="sheet-title" onKeyDown={move}>
        <div>
          Thread matches
          <span role="status">{matches.length} {matches.length === 1 ? "result" : "results"} in {recent ? "recent messages" : "this thread"}</span>
        </div>
        <button className="icon-btn" type="button" onClick={onClose} aria-label="Close matches"><IconClose /></button>
      </div>
      <div ref={list} className="thread-match-list" onKeyDown={move}>
        {matches.slice(first, limit).map(({ id, source, text, at }, index) => {
          const Icon = sources[source];
          const showDay = !index || !sameDay(at, matches[first + index - 1]!.at);
          return (
            <Fragment key={id}>
              {showDay && <div className="match-day">{dayLabel(at)}</div>}
              <button type="button" className="thread-match-row" aria-current={current === first + index || undefined} onClick={() => onSelect(id)}>
                <span className="match-origin">
                  <Icon aria-hidden /> {source}
                  <time dateTime={at} title={fullDateTime(at)} aria-label={fullDateTime(at)}>{shortTime(at)}</time>
                </span>
                <span className="match-context" dir="auto">{snippet(text, pattern, true)}</span>
                <IconChevron aria-hidden />
              </button>
            </Fragment>
          );
        })}
      </div>
      {lastPage > 0 && (
        <div className="match-pages">
          <button type="button" disabled={!first} onClick={() => setStart(first - pageSize)}>Newer</button>
          <span role="status">{first + 1}–{limit} of {matches.length}</span>
          <button type="button" disabled={first === lastPage} onClick={() => setStart(first + pageSize)}>Older</button>
        </div>
      )}
    </Sheet>, document.body,
  );
}
