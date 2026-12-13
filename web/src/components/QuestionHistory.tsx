import { useLayoutEffect, useMemo, useState } from "react";
import { questionLabels, questionStatus, useQuestionClock } from "../lib/questions";
import { compactTime, compareTimestamps, fullDateTime, shortTime } from "../lib/time";
import type { Question, QuestionOption, QuestionStatus } from "../lib/types";
import { useQuestionSearch } from "./useQuestionSearch";
import { Sheet } from "./Common";
import { highlightMatch } from "./highlightMatch";
import { IconCheck, IconChevron, IconClose, IconQuestion } from "./Icons";
import "./question-history.css";

const filters = ["All", "Answered", "Pending", "Closed"] as const;
const pageSize = 30;
type Filter = typeof filters[number];
const category = (status: QuestionStatus): Filter =>
  status === "pending" ? "Pending" : status === "answered" ? "Answered" : "Closed";

// A word remembered from a choice may never appear in the prompt or
// answer. Keep its source so an alternative cannot look like a decision.
function historyRow(q: Question, match: RegExp | null) {
  const answer = q.status === "answered" ? q.answer : null;
  const selected = answer?.selected ?? [];
  let option: QuestionOption | undefined;
  if (match && !match.test(q.prompt) && !selected.some(label => match.test(label)) && !match.test(answer?.text ?? "")) {
    option = q.options.find(o => match.test(o.label) || match.test(o.description ?? ""));
    if (!option) return null;
  }
  return { q, selected, note: answer?.text, option };
}

function SelectedChoices({ labels, match }: { labels: string[]; match: RegExp | null }) {
  const shown = labels.slice(0, 3);
  if (match && labels.length > shown.length && !shown.some(label => match.test(label))) {
    const hit = labels.find(label => match.test(label));
    if (hit) shown[shown.length - 1] = hit;
  }
  const more = labels.length - shown.length;
  return (
    <span className="history-selected">
      {shown.map(label => (
        <span key={label}><IconCheck aria-hidden /><bdi>{highlightMatch(label, match, { before: 26 })}</bdi></span>
      ))}
      {more > 0 && <span aria-label={more + " more choices"}>+{more}</span>}
    </span>
  );
}

type Props = {
  questions: Question[];
  onClose: () => void;
  onJump: (question: Question) => void;
};

export function QuestionHistory({ questions, onClose, onJump }: Props) {
  const now = useQuestionClock(questions);
  const { match, list, field, clear, moveFocus } = useQuestionSearch("Search questions, choices and answers", "Search questions and answers");
  const [filter, setFilter] = useState<Filter>("All");
  const [limit, setLimit] = useState(pageSize);
  // Live updates and the initial page can arrive in either order.
  const ordered = useMemo(() => [...questions]
    .sort((a, b) => compareTimestamps(b.created_at, a.created_at) || b.id.localeCompare(a.id)), [questions]);
  // A ticking deadline only changes status. Search the full history when
  // the query changes, then lay out just the rows the reader requested.
  const matches = useMemo(() => ordered.map(q => historyRow(q, match)).filter(row => row !== null), [ordered, match]);
  const rows = filter === "All" ? matches : matches.filter(({ q }) => category(questionStatus(q, now)) === filter);
  const visible = rows.slice(0, limit).map(row => ({ ...row, status: questionStatus(row.q, now) }));

  useLayoutEffect(() => {
    setLimit(pageSize);
    list.current?.scrollTo(0, 0);
  }, [filter, match]);
  return (
    <Sheet className="question-history" label="Questions and answers" onClose={onClose} fitKeyboard>
      <div className="sheet-title">
        Questions and answers
        <button type="button" className="icon-btn" aria-label="Close question history" onClick={onClose}><IconClose /></button>
      </div>
      {field}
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
        {visible.map(({ q, status, selected, note, option }) => (
          <button key={q.id} className="history-question" type="button" onClick={() => onJump(q)}
            onKeyDown={moveFocus}>
            <span className="history-label" data-status={status}>
              {status === "answered" ? <IconCheck aria-hidden /> : <IconQuestion aria-hidden />}
              {questionLabels[status]}
              <time dateTime={q.created_at} title={fullDateTime(q.created_at)}>
                {compactTime(q.created_at, now)}
                {now - Date.parse(q.created_at) >= 86400000 && " · " + shortTime(q.created_at)}
              </time>
            </span>
            <span className="history-prompt" dir="auto">{highlightMatch(q.prompt, match, { before: 52 })}</span>
            {selected.length > 0 && <SelectedChoices labels={selected} match={match} />}
            {note && <span className="history-answer" dir="auto">{highlightMatch(note, match, { before: 42 })}</span>}
            {option && (
              <span className="history-option">
                <span>{status !== "answered" ? "Choice" : selected.includes(option.label) ? "Selected choice" : "Other choice"}</span>
                <bdi>{highlightMatch(option.label, match, { before: 28 })}</bdi>
                {option.description && <bdi>{highlightMatch(option.description, match, { before: 36 })}</bdi>}
              </span>
            )}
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
