import { useState } from "react";
import { createPortal } from "react-dom";
import type { ReplyAttempt, RetryState } from "../lib/reply";
import { Avatar, CopyButton, Sheet } from "./Common";
import { IconAttach, IconClose, IconRefresh } from "./Icons";

interface Props {
  attempt: ReplyAttempt;
  state: RetryState;
  onDismiss: () => void;
  onRetry: () => void;
  onRestore?: () => void;
}

const deliveryLabels = { interrupt: "Interrupt and send now", after_turn: "After this turn", queue: "Queue" };

export function ReplyFailure({ attempt, state, onDismiss, onRetry, onRestore }: Props) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const delivery = attempt.routing?.delivery;
  const changed = state !== "same";
  const blocked = state === "recipient" || state === "missing-file";
  return (
    <>
      <div className="reply-delivery failed">
        <span role="alert">{changed ? "Previous message failed" : attempt.error}</span>
        {changed ? (
          <button type="button" className="retry" aria-haspopup="dialog" onClick={() => setOpen(true)}>Review</button>
        ) : (
          <button type="button" className="retry" onClick={onRetry}>Retry</button>
        )}
        <button type="button" className="icon-btn" aria-label="Dismiss send error" onClick={onDismiss}><IconClose aria-hidden /></button>
      </div>
      {open && createPortal(
        <Sheet label="Failed message" className="delivery-sheet failed-message" onClose={close} fitKeyboard>
          <div className="sheet-title">
            Failed message
            <button type="button" className="icon-btn" aria-label="Close failed message" onClick={close}><IconClose /></button>
          </div>
          <div className="failed-recipient">
            <Avatar name={attempt.recipient} small />
            <div>To <bdi>{attempt.recipient}</bdi>{delivery && <small>{deliveryLabels[delivery]}</small>}</div>
          </div>
          <div className="delivery-preview">
            {attempt.body && <p dir="auto" tabIndex={0}>{attempt.body}</p>}
            {attempt.files.map(file => <small key={file.key}><IconAttach aria-hidden /><bdi>{file.name}</bdi></small>)}
          </div>
          <p className="failure-reason">{attempt.error}</p>
          <p className="retry-guidance" role="status">
            {state === "recipient" ? (onRestore
              ? "The recipient changed. Restore the original recipient in your draft before retrying."
              : "The original recipient is no longer available. Choose a recipient in your draft before sending a new message.") :
              state === "missing-file" ? "An original file is no longer attached. Review the files in your draft before sending a new message." :
                state === "edited" ? "Retry sends only the message shown here. New text and extra files stay in your draft." :
                  "You can retry this message now."}
          </p>
          <div className="retry-actions">
            {attempt.body && <CopyButton text={attempt.body} className="btn" label="Copy text" showLabel />}
            {state === "recipient" && onRestore ?
              <button type="button" className="btn primary" onClick={() => { close(); onRestore(); }}>Restore recipient</button> :
              blocked ? <button type="button" className="btn primary" onClick={close}>Back to draft</button> :
              <button type="button" className="btn primary" onClick={onRetry}><IconRefresh aria-hidden />Retry original</button>}
          </div>
        </Sheet>, document.body,
      )}
    </>
  );
}
