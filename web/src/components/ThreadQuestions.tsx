import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast, useStore } from "../lib/store";
import { compactTime, countdown, serverNow, shortTime, useNow } from "../lib/time";
import type { Question } from "../lib/types";
import { Sheet } from "./Common";
import { IconChevron, IconClock, IconClose, IconQuestion } from "./Icons";

const expiry = (q: Question) => q.expires_at ? Date.parse(q.expires_at) : Infinity;

export function ThreadQuestions({ questions }: { questions: Question[] }) {
  const [open, setOpen] = useState(false);
  const drafts = useStore(s => s.questionDrafts);
  // Match the cards' local expiry, even if the event stream is offline.
  const now = useNow(questions.some(q => {
    const remaining = expiry(q) - serverNow();
    return remaining > 0 && remaining < 10 * 60 * 1000;
  }) ? 1000 : 30000);
  const pending = questions.filter(q => expiry(q) > now).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const first = pending[0];
  useEffect(() => { if (!first) setOpen(false); }, [first]);
  if (!first) return null;

  const jump = (q: Question) => {
    setOpen(false);
    // Let the sheet restore the document scroll and focus before we move.
    requestAnimationFrame(() => {
      const card = document.getElementById(`q-prompt-${q.id}`)?.closest<HTMLElement>(".question");
      if (!card || card.classList.contains("resolved") || expiry(q) <= serverNow()) {
        toast("That question is no longer pending.");
        return;
      }
      card.tabIndex = -1;
      card.focus({ preventScroll: true });
      card.scrollIntoView({ block: "start" });
    });
  };
  const multiple = pending.length > 1;
  const soonest = pending.reduce((t, q) => Math.min(t, expiry(q)), Infinity) - now;
  return (
    <>
      <button type="button" className="thread-questions" aria-haspopup={multiple ? "dialog" : undefined}
        aria-label={multiple ? `View ${pending.length} pending questions` : "Jump to pending question"}
        aria-description={soonest < 120000 ? `Next question expires in ${countdown(soonest)}` : undefined}
        onClick={() => multiple ? setOpen(true) : jump(first)}>
        <IconQuestion aria-hidden />{multiple ? `${pending.length} questions` : "1 question"}
        {soonest < 120000 && <span className="question-countdown" title="Time left on the next question">
          <IconClock aria-hidden />{countdown(soonest)}
        </span>}
      </button>
      {open && createPortal(
        <Sheet className="question-picker" label="Pending questions" onClose={() => setOpen(false)}>
          <div className="sheet-title">
            Pending questions
            <button type="button" className="icon-btn" aria-label="Close pending questions" onClick={() => setOpen(false)}><IconClose /></button>
          </div>
          {pending.map(q => {
            const remaining = expiry(q) - now;
            const draft = drafts[q.id];
            return (
              <button key={q.id} className="question-choice" type="button" onClick={() => jump(q)}>
                <span>
                  <span className="question-choice-meta">
                    <time dateTime={q.created_at}>
                      {compactTime(q.created_at, now)}
                      {now - Date.parse(q.created_at) >= 86400000 && ` · ${shortTime(q.created_at)}`}
                    </time>
                    {draft && (draft.text.trim() || draft.selected.length > 0) && <strong>Draft</strong>}
                    {q.expires_at && <span className={remaining < 120000 ? "urgent" : ""}>Expires in {countdown(remaining)}</span>}
                  </span>
                  <span className="question-choice-text" dir="auto">{q.prompt}</span>
                </span>
                <IconChevron aria-hidden />
              </button>
            );
          })}
        </Sheet>, document.body)}
    </>
  );
}
