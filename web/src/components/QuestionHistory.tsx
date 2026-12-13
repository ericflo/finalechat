import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { questionLabels, questionStatus, useQuestionClock } from "../lib/questions";
import { compactTime, fullDateTime, shortTime } from "../lib/time";
import type { Question, QuestionStatus } from "../lib/types";
import { useSearchPattern } from "../lib/useSearchPattern";
import { Sheet } from "./Common";
import { highlightMatch } from "./highlightMatch";
import { IconCheck, IconChevron, IconClose, IconQuestion, IconSearch } from "./Icons";
import "./question-history.css";

const filters = ["All", "Answered", "Pending", "Closed"] as const;
const pageSize = 30;
type Filter = typeof filters[number];
const category = (status: QuestionStatus): Filter =>
  status === "pending" ? "Pending" : status === "answered" ? "Answered" : "Closed";

type Props = {
  questions: Question[];
  onClose: () => void;
  onJump: (question: Question) => void;
};

export function QuestionHistory({ questions, onClose, onJump }: Props) {
  const now = useQuestionClock(questions);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const [limit, setLimit] = useState(pageSize);
  const match = useSearchPattern(query.trim());
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Live updates and the initial page can arrive in either order.
  const ordered = useMemo(() => [...questions]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(q => ({
      q, answer: q.status === "answered" && q.answer
        ? [q.answer.selected.join(", "), q.answer.text].filter(Boolean).join(" · ") : "",
    })), [questions]);
  // Search the full history but lay out only the results the reader requested.
  const rows = useMemo(() => ordered.filter(({ q, answer }) =>
    (filter === "All" || category(questionStatus(q, now)) === filter) &&
    (!match || match.test(q.prompt) || match.test(answer))
  ), [ordered, now, match, filter]);

  const visible = rows.slice(0, limit).map(row => ({ ...row, status: questionStatus(row.q, now) }));

  useLayoutEffect(() => {
    setLimit(pageSize);
    list.current?.scrollTo(0, 0);
  }, [filter, match]);
  const clear = () => {
    setQuery("");
    search.current?.focus();
  };
  return (
    <Sheet className="question-history" label="Questions and answers" onClose={onClose} fitKeyboard>
      <div className="sheet-title">
        Questions and answers
        <button type="button" className="icon-btn" aria-label="Close question history" onClick={onClose}><IconClose /></button>
      </div>
      <div className="search">
        <IconSearch aria-hidden />
        <input type="search" placeholder="Search questions and answers" aria-label="Search questions and answers"
          ref={search} value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape" && query) {
              event.preventDefault();
              event.stopPropagation();
              clear();
            } else if (event.key === "ArrowDown" || event.key === "Enter") {
              event.preventDefault();
              list.current?.querySelector<HTMLButtonElement>(".history-question")?.focus();
            }
          }} />
        {query && <button type="button" aria-label="Clear question search" onClick={clear}><IconClose aria-hidden /></button>}
      </div>
      <div className="history-filters" role="group" aria-label="Question status">
        {filters.map(value => (
          <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>
        ))}
      </div>
      <div className="history-count" role="status">
        {questions.length >= 500 && rows.length === questions.length ? "Latest " : ""}
        {rows.length} {rows.length === 1 ? "question" : "questions"}
        {questions.length >= 500 && rows.length !== questions.length && " · From the latest " + questions.length}
      </div>
      <div className="history-questions" ref={list}>
        {visible.map(({ q, status, answer }) => (
          <button key={q.id} className="history-question" type="button" onClick={() => onJump(q)}
            onKeyDown={event => {
              if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
              event.preventDefault();
              const down = event.key === "ArrowDown";
              const next = down ? event.currentTarget.nextElementSibling : event.currentTarget.previousElementSibling;
              if (next instanceof HTMLButtonElement) next.focus();
              else if (!down) search.current?.focus();
            }}>
            <span className="history-label" data-status={status}>
              {status === "answered" ? <IconCheck aria-hidden /> : <IconQuestion aria-hidden />}
              {questionLabels[status]}
              <time dateTime={q.created_at} title={fullDateTime(q.created_at)}>
                {compactTime(q.created_at, now)}
                {now - Date.parse(q.created_at) >= 86400000 && " · " + shortTime(q.created_at)}
              </time>
            </span>
            <span className="history-prompt" dir="auto">{highlightMatch(q.prompt, match, { before: 52 })}</span>
            {answer && <span className="history-answer" dir="auto">{highlightMatch(answer, match, { before: 52 })}</span>}
            <IconChevron aria-hidden />
          </button>
        ))}
        {limit < rows.length && (
          <button type="button" className="btn block" onClick={event => {
            setLimit(limit + pageSize);
            if (!event.detail) requestAnimationFrame(() =>
              list.current?.querySelectorAll<HTMLButtonElement>(".history-question")[limit]?.focus());
          }}>
            Show {Math.min(pageSize, rows.length - limit)} more
          </button>
        )}
        {!rows.length && (
          <div className="empty compact">
            <h2>{match ? "No matches" : "No " + filter.toLowerCase() + " questions"}</h2>
            <button className="btn small" type="button" onClick={() => { setFilter("All"); clear(); }}>Show all questions</button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
