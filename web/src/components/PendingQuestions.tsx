import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { threadTitle } from "../lib/inbox";
import { useQuestionSearch } from "./useQuestionSearch";
import { questionExpiry as expiry, useQuestionClock } from "../lib/questions";
import { toast, useStore } from "../lib/store";
import { compactTime, countdown, serverNow, shortTime } from "../lib/time";
import type { Question } from "../lib/types";
import { Sheet } from "./Common";
import { IconChevron, IconClock, IconClose, IconList, IconQuestion } from "./Icons";
import { highlightMatch } from "./highlightMatch";
import "./pending-questions.css";

export function focusQuestion(q: Question, pendingOnly = false) {
  // Let the sheet restore the document scroll and focus before we move.
  requestAnimationFrame(() => {
    const card = document.getElementById(`q-prompt-${q.id}`)?.closest<HTMLElement>(".question");
    if (!card || (pendingOnly && (card.classList.contains("resolved") || expiry(q) <= serverNow()))) {
      toast(pendingOnly ? "That question is no longer pending." : "That question is no longer available.");
      return;
    }
    card.tabIndex = -1;
    card.focus({ preventScroll: true });
    card.scrollIntoView({ block: "start" });
  });
}

type Props = { questions: Question[]; onReveal?: (q: Question) => void };

export function PendingQuestions({ questions, onReveal }: Props) {
  const [open, setOpen] = useState(false);
  // The inbox keeps cards in place as deadlines approach. Only the picker
  // puts earlier deadlines first, with older questions breaking ties.
  const now = useQuestionClock(questions);
  const pending = questions.filter(q => q.status === "pending" && expiry(q) > now)
    .sort((a, b) => expiry(a) - expiry(b) || a.created_at.localeCompare(b.created_at));
  const first = pending[0];
  useEffect(() => { if (!first) setOpen(false); }, [first]);
  if (!first) return null;

  const jump = (q: Question) => {
    setOpen(false);
    onReveal?.(q);
    focusQuestion(q, true);
  };
  const multiple = pending.length > 1;
  // A live answer can leave one question while the reader is still choosing.
  if (onReveal && !multiple && !open) return null;
  const soonest = expiry(first) - now;
  const urgent = soonest < 120000;
  return (
    <>
      <button type="button" className={onReveal ? "inbox-question-list" : "thread-questions"}
        aria-haspopup={multiple ? "dialog" : undefined}
        aria-label={multiple ? `View ${pending.length} pending questions` : "Jump to pending question"}
        aria-description={urgent ? `Next question expires in ${countdown(soonest)}` : undefined}
        onClick={event => {
          if (!multiple) return jump(first);
          event.currentTarget.focus({ preventScroll: true });
          setOpen(true);
        }}>
        {onReveal ? <><IconList aria-hidden /><span className="list-label">List</span></>
          : <><IconQuestion aria-hidden />{multiple ? `${pending.length} questions` : "1 question"}</>}
        {urgent && <span className="question-countdown" title="Time left on the next question">
          <IconClock aria-hidden />{countdown(soonest)}
        </span>}
      </button>
      {open && createPortal(
        <QuestionPicker pending={pending} now={now} inbox={!!onReveal} onJump={jump} onClose={() => setOpen(false)} />,
        document.body)}
    </>
  );
}

type PickerProps = {
  pending: Question[];
  now: number;
  inbox: boolean;
  onJump: (q: Question) => void;
  onClose: () => void;
};

function QuestionPicker({ pending, now, inbox, onJump, onClose }: PickerProps) {
  const drafts = useStore(s => s.questionDrafts);
  const threads = useStore(s => s.threads);
  // Keep the input still as filtering or live answers remove rows.
  const [compact] = useState(pending.length < 4);
  const { match, list, field, moveFocus } = useQuestionSearch(
    "Search pending questions", inbox ? "Search questions, threads or agents" : "Search questions",
  );
  const rows = pending.map(q => {
    const thread = inbox && threads[q.thread_id];
    const name = thread ? threadTitle(thread) : "";
    const agent = thread && thread.agent !== name ? thread.agent : "";
    return { q, name, agent };
  }).filter(({ q, name, agent }) => !match || [q.prompt, name, agent].some(value => value && match.test(value)));
  useLayoutEffect(() => { list.current?.scrollTo(0, 0); }, [match, list]);
  return (
    <Sheet className={compact ? "question-picker compact" : "question-picker"} label="Pending questions" onClose={onClose} fitKeyboard>
      <div className="sheet-title">
        Pending questions
        <button type="button" className="icon-btn" aria-label="Close pending questions" onClick={onClose}><IconClose /></button>
      </div>
      {field}
      <div className="question-choices" ref={list}>
        {rows.map(({ q, name, agent }) => {
          const remaining = expiry(q) - now;
          const draft = drafts[q.id];
          return (
            <button key={q.id} className="question-choice" type="button" onClick={() => onJump(q)}
              onKeyDown={moveFocus}>
              <span>
                {name && <span className="question-source">
                  <bdi>{highlightMatch(name, match, { before: 15 })}</bdi>
                  {agent && <> · <bdi>{highlightMatch(agent, match, { before: 12 })}</bdi></>}
                </span>}
                <span className="question-choice-meta">
                  <time dateTime={q.created_at}>
                    {compactTime(q.created_at, now)}
                    {now - Date.parse(q.created_at) >= 86400000 && ` · ${shortTime(q.created_at)}`}
                  </time>
                  {draft && (draft.text.trim() || draft.selected.length > 0) && <strong>Draft</strong>}
                  {q.expires_at && <span className={remaining < 120000 ? "urgent" : ""}>Expires in {countdown(remaining)}</span>}
                </span>
                <span className="question-choice-text" dir="auto">{highlightMatch(q.prompt, match, { before: 28 })}</span>
              </span>
              <IconChevron aria-hidden />
            </button>
          );
        })}
        {!rows.length && <p role="status">No matching questions</p>}
      </div>
    </Sheet>
  );
}
