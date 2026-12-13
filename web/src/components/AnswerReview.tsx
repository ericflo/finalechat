import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Sheet } from "./Common";
import { IconCheck, IconClose, IconDown } from "./Icons";
import "./answer-review.css";

type Props = {
  prompt: string;
  selected: string[];
  note: string;
  canSubmit: boolean;
  onChange: (choices: string[]) => void;
  onClose: () => void;
  onSend: () => void;
};

export function AnswerReview({ prompt, selected, note, canSubmit, onChange, onClose, onSend }: Props) {
  // Keep unchecked choices within reach until the reader leaves the review.
  // Restoring a choice also restores its original place in the answer.
  const [choices] = useState(selected);
  const body = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLElement>(null);
  const [scrollable, setScrollable] = useState(false);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const measure = () => setScrollable(el.scrollHeight > el.clientHeight + 2);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (noteRef.current) observer.observe(noteRef.current);
    return () => observer.disconnect();
  }, [note]);

  const toggle = (choice: string) => {
    const active = new Set(selected);
    if (!active.delete(choice)) active.add(choice);
    onChange(choices.filter(label => active.has(label)));
  };
  return createPortal(
    <Sheet label="Review answer" className="answer-review" onClose={onClose}>
      <header>
        <h2>Review answer</h2>
        {note && scrollable && (
          <button type="button" className="review-jump" aria-label="Jump to your note" onClick={() => {
            noteRef.current?.focus({ preventScroll: true });
            noteRef.current?.scrollIntoView({ block: "start" });
          }}>Note <IconDown aria-hidden /></button>
        )}
        <button type="button" className="icon-btn" aria-label="Close review" onClick={onClose}><IconClose /></button>
      </header>
      <div ref={body} className="answer-scroll" role="region" aria-label="Your answer" tabIndex={scrollable ? 0 : undefined}>
        <div className="review-prompt" dir="auto">{prompt}</div>
        <h3 aria-live="polite">{selected.length} selected</h3>
        <div className="review-choices" role="group" aria-label="Your choices">
          {choices.map(label => (
            <button key={label} type="button" role="checkbox" aria-checked={selected.includes(label)}
              onClick={() => toggle(label)}>
              <span aria-hidden>{selected.includes(label) && <IconCheck />}</span>
              <bdi>{label}</bdi>
            </button>
          ))}
        </div>
        {note && (
          <section ref={noteRef} tabIndex={-1} aria-label="Your note">
            <h3>Your note</h3>
            <p dir="auto">{note}</p>
          </section>
        )}
      </div>
      <footer>
        <button type="button" className="btn" onClick={onClose}>Back to edit</button>
        <button type="button" className="btn primary" disabled={!canSubmit} onClick={onSend}>Send answer</button>
      </footer>
    </Sheet>,
    document.body,
  );
}
