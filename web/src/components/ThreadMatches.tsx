import { Fragment, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { dayLabel, fullDateTime, sameDay, shortTime } from "../lib/time";
import { moveInSection, ThreadSections, useSectionScroll } from "./ThreadSections";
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
  const lead = full ? 36 : 12;
  const tail = full ? 120 : 72;
  // Cut at a word boundary if possible. Keep a useful stretch of
  // contiguous text for paths, code and scripts without spaces.
  const start = Math.max(0, before.length - lead);
  const boundary = before.indexOf(" ", start);
  const from = start && before[start - 1] !== " " && boundary >= start && boundary - start < lead / 2
    ? boundary + 1 : start;
  const prefix = (from ? "…" : "") + before.slice(from).join("");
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
type Filter = ThreadMatch["source"] | "All";
const pageOf = (index: number) => Math.floor(Math.max(0, index) / pageSize) * pageSize;

export function ThreadMatches({ matches, pattern, current, recent, onClose, onSelect }: Props) {
  // Narrow just the picker. Selecting a row returns its id to the
  // original search so the next/previous buttons keep their full scope.
  const [filter, setFilter] = useState<Filter>("All");
  const [start, setStart] = useState(() => pageOf(current));
  const counts = new Map<Filter, number>();
  for (const { source } of matches) counts.set(source, (counts.get(source) ?? 0) + 1);
  // Source order stays stable when a live message arrives.
  const choices: [Filter, string, number][] = [["All", "All", matches.length]];
  for (const source of Object.keys(sources) as ThreadMatch["source"][]) {
    const count = counts.get(source);
    if (count) choices.push([source, source, count]);
  }
  const selectedId = matches[current]?.id;
  const section = counts.has(filter) ? filter : "All";
  const narrowed = (by: Filter) => by === "All" ? matches : matches.filter(row => row.source === by);
  const results = narrowed(section);
  const lastPage = pageOf(results.length - 1);
  const first = Math.min(start, lastPage);
  const limit = Math.min(first + pageSize, results.length);
  const list = useRef<HTMLDivElement>(null);
  useSectionScroll(list, section + first);

  const move = (event: KeyboardEvent) => moveInSection(list.current, event);

  return createPortal(
    <Sheet className="thread-matches" label="Thread matches" onClose={onClose}>
      <div className="sheet-title" onKeyDown={move}>
        <div>
          Thread matches
          <span role="status">{matches.length} {matches.length === 1 ? "result" : "results"} in {recent ? "recent messages" : "this thread"}</span>
        </div>
        <button className="icon-btn" type="button" onClick={onClose} aria-label="Close matches"><IconClose /></button>
      </div>
      {choices.length > 2 && (
        <ThreadSections label="Filter results by source" list={list} current={section}
          choices={choices}
          onChange={key => {
            setFilter(key);
            setStart(pageOf(narrowed(key).findIndex(row => row.id === selectedId)));
          }} />
      )}
      <div ref={list} className="thread-match-list" onKeyDown={move}>
        {results.slice(first, limit).map(({ id, source, text, at }, index) => {
          const Icon = sources[source];
          const showDay = !index || !sameDay(at, results[first + index - 1]!.at);
          return (
            <Fragment key={id}>
              {showDay && <div className="match-day">{dayLabel(at)}</div>}
              <button type="button" className="thread-match-row" aria-current={selectedId === id || undefined} onClick={() => onSelect(id)}>
                <span className="match-origin">
                  <span><Icon aria-hidden />{source}</span>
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
          <span role="status">{first + 1}–{limit} of {results.length}</span>
          <button type="button" disabled={first === lastPage} onClick={() => setStart(first + pageSize)}>Older</button>
        </div>
      )}
    </Sheet>, document.body,
  );
}
