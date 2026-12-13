import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fullDateTime } from "../lib/time";
import type { Answer, Question, QuestionOption } from "../lib/types";
import { CopyButton, Linkified, ManualCopy, Sheet } from "./Common";
import { IconCheck, IconChevron, IconClose, IconLink } from "./Icons";
import "./answered-question.css";

type Props = { question: Question; answer: Answer };

function Choices({ labels, options }: { labels: string[]; options?: QuestionOption[] }) {
  if (!labels.length) return null;
  return (
    <ul className="answered-choices" aria-label="Selected choices">
      {labels.map(label => {
        const description = options?.find(option => option.label === label)?.description;
        return (
          <li key={label}>
            <IconCheck aria-hidden />
            <div>
              <div dir="auto"><Linkified text={label} /></div>
              {description && <p dir="auto"><Linkified text={description} /></p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function AnsweredQuestion({ question, answer }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <div className="q-answer">
      <div className="answer-heading">
        <span className="who">You answered</span>
        <button type="button" aria-haspopup="dialog" aria-label="Answer details" onClick={() => setOpen(true)}>
          Details <IconChevron aria-hidden />
        </button>
      </div>
      <Choices labels={answer.selected} />
      {answer.text && <div className="answered-note" dir="auto"><Linkified text={answer.text} /></div>}
      {open && <AnswerDetails question={question} answer={answer} onClose={() => setOpen(false)} />}
    </div>
  );
}

function AnswerDetails({ question, answer, onClose }: Props & { onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  const [manual, setManual] = useState<string | null>(null);
  const { thread_id, id, prompt, created_at, answered_at, options } = question;
  const { selected, text } = answer;
  // Labels can contain commas. Preserve one choice per line and keep
  // the freeform response separate from the options the agent supplied.
  const content = [selected.join("\n"), text].filter(Boolean).join("\n\n");
  const url = location.origin + "/t/" + encodeURIComponent(thread_id) + "?q=" + encodeURIComponent(id);
  const other = options.filter(option => !selected.includes(option.label));
  return createPortal(
    <Sheet label="Answer details" className="answer-review answer-details" onClose={onClose}>
      <header>
        <h2>Answer details</h2>
        <button ref={close} type="button" className="icon-btn" aria-label="Close answer details" onClick={onClose}><IconClose /></button>
      </header>
      {manual !== null ? (
        <div className="answer-scroll">
          <ManualCopy text={manual} backLabel="Back to details" onBack={() => {
            setManual(null);
            close.current?.focus({ preventScroll: true });
          }} />
        </div>
      ) : (
        <>
          <div className="answer-scroll" role="region" aria-label="Question and answer" tabIndex={0}>
            <time dateTime={created_at}>Asked {fullDateTime(created_at)}</time>
            <div className="review-prompt" dir="auto"><Linkified text={prompt} /></div>
            <div className="answer-record">
              {answered_at && <time dateTime={answered_at}>Answered {fullDateTime(answered_at)}</time>}
              <Choices labels={selected} options={options} />
              {text && <div className="answered-note" dir="auto"><Linkified text={text} /></div>}
            </div>
            {other.length > 0 && (
              <details>
                <summary><IconChevron aria-hidden /> Other {other.length === 1 ? "choice" : "choices"} ({other.length})</summary>
                {other.map(option => (
                  <div className="answer-alternative" key={option.label}>
                    <div dir="auto"><Linkified text={option.label} /></div>
                    {option.description && <p dir="auto"><Linkified text={option.description} /></p>}
                  </div>
                ))}
              </details>
            )}
          </div>
          <footer>
            <CopyButton className="btn" icon={<IconLink aria-hidden />} label="Copy link" text={url} showLabel
              confirmation="Link copied. Only your account can open it." onResult={ok => { if (!ok) setManual(url); }} />
            <CopyButton className="btn primary" label="Copy answer" text={content} showLabel
              onResult={ok => { if (!ok) setManual(content); }} />
          </footer>
        </>
      )}
    </Sheet>,
    document.body,
  );
}
