import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { goBack, historyEntryKey } from "../lib/router";
import { markUnread, onMessageRemoved, toast } from "../lib/store";
import { fullDateTime } from "../lib/time";
import type { Message, Thread } from "../lib/types";
import { CopyButton, Sheet } from "./Common";
import { IconLink, IconMore, IconUnread } from "./Icons";
import { InspectMessage } from "./InspectMessage";
import { messagePath } from "./LinkedMessage";
import "./message-actions.css";

export type MessageCopy = { text: string; label: string };
type Tools = { message: Message; copy?: MessageCopy; inspectThread?: Thread };
export type MessageMenu = Tools & { mode: "more" | "unread" };
type Open = (menu: MessageMenu) => void;
const Actions = createContext<{ direct: boolean; open: Open } | null>(null);

// Use the same pointer rule as the hover toolbar. A single subscription
// covers the transcript, including archived messages and changes of input.
const pointer = matchMedia("(hover: hover) and (pointer: fine) and (not (any-pointer: coarse))");
const subscribe = (changed: () => void) => {
  pointer.addEventListener("change", changed);
  return () => pointer.removeEventListener("change", changed);
};
const directActions = () => pointer.matches;

export function MessageActionProvider({ open, children }: { open: Open; children: ReactNode }) {
  const direct = useSyncExternalStore(subscribe, directActions);
  const value = useMemo(() => ({ direct, open }), [direct, open]);
  return <Actions.Provider value={value}>{children}</Actions.Provider>;
}

function Copies({ message, copy, onResult }: Tools & { onResult?: (fallback: string | null) => void }) {
  const link = location.origin + messagePath(message.thread_id, message.id);
  const feedback = (text: string) => onResult && ((ok: boolean) => onResult(ok ? null : text));
  return (
    <>
      {copy && (
        <CopyButton {...copy} className={onResult ? "item" : "message-action"} showLabel={!!onResult}
          confirmation={onResult ? "Copied to clipboard" : undefined} onResult={feedback(copy.text)} />
      )}
      <CopyButton text={link} className={onResult ? "item" : "message-action message-link"}
        label="Copy message link" icon={<IconLink aria-hidden />} confirmation="Link copied. Only your account can open it."
        showLabel={!!onResult} onResult={feedback(link)} />
    </>
  );
}

export function MessageTools(props: Tools) {
  const actions = useContext(Actions);
  const { message, inspectThread } = props;
  if (actions && !actions.direct) {
    return (
      <button className="message-action message-more" type="button" aria-label="More message actions"
        aria-haspopup="dialog" onClick={() => actions.open({ ...props, mode: "more" })}>
        <IconMore aria-hidden />
      </button>
    );
  }
  return (
    <>
      <Copies {...props} />
      {actions && message.sender !== "user" && (
        <button className="message-action mark-unread" type="button" title="Mark unread from here"
          aria-label="Mark unread from here" aria-haspopup="dialog" onClick={() => actions.open({ ...props, mode: "unread" })}>
          <IconUnread aria-hidden />
        </button>
      )}
      {inspectThread && <InspectMessage message={message} thread={inspectThread} />}
    </>
  );
}

export function MessageActionSheet({ menu, backTo, onClose }: {
  menu: MessageMenu; backTo: "/" | "/saved" | "/search"; onClose: () => void;
}) {
  const { message, inspectThread, mode } = menu;
  const tools = useRef<HTMLFieldSetElement>(null);
  const [manual, setManual] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const present = useRef(true);
  useEffect(() => {
    present.current = true;
    const off = onMessageRemoved((thread, id) => {
      if (thread !== message.thread_id || id !== message.id) return;
      present.current = false;
      onClose();
      toast("That message was removed.");
    });
    return () => { off(); present.current = false; };
  }, [message, onClose]);

  const confirm = async () => {
    if (busy) return;
    const entry = historyEntryKey();
    setError("");
    setBusy(true);
    try {
      await markUnread(message.thread_id, message.id);
      if (!present.current || entry !== historyEntryKey()) return;
      goBack(backTo);
      toast("Marked as unread", "success");
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : "Couldn’t mark this message unread.");
    }
  };

  const destination = backTo === "/saved" ? "Saved" : backTo === "/search" ? "search results" : "the inbox";
  const excerpt = menu.copy?.text.trim() || message.body.trim() || message.attachments?.map(a => a.filename).join(", ");
  const more = mode === "more";
  const label = more ? "Message actions" : "Mark unread from here";
  const cancel = <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>;
  const action = busy ? "Marking…" : error ? "Retry" : more ? "Mark unread from here" : "Mark unread";
  const failure = error && <p role="alert">{error}</p>;
  return (
    <Sheet label={label} onClose={() => { if (!busy) onClose(); }}>
      <div className="confirm message-options">
        <h2>{more ? label : label + "?"}</h2>
        <div className="message-action-preview">
          <time dateTime={message.created_at}>{fullDateTime(message.created_at)}</time>
          {excerpt && <div dir="auto">{excerpt.slice(0, 512)}</div>}
        </div>
        {manual !== null ? (
          <>
            <p>Clipboard access is blocked. Select the text below and copy it manually.</p>
            <textarea aria-label="Text to copy" dir="auto" readOnly value={manual} autoFocus onFocus={e => e.target.select()} />
            <button type="button" className="btn" onClick={() => {
              setManual(null);
              requestAnimationFrame(() => tools.current?.querySelector("button")?.focus());
            }}>Back to actions</button>
          </>
        ) : more ? (
          <>
            <fieldset ref={tools} disabled={busy}>
              <Copies {...menu} onResult={text => {
                if (!present.current || tools.current?.disabled) return;
                if (text === null) onClose();
                else setManual(text);
              }} />
              {inspectThread && <InspectMessage message={message} thread={inspectThread} showLabel />}
              {message.sender !== "user" && (
                <button className="item" type="button" aria-label={action} aria-describedby="unread-destination" onClick={() => void confirm()}>
                  <IconUnread aria-hidden />
                  <span className="item-text">{action}<small id="unread-destination">Return to {destination}.</small></span>
                </button>
              )}
            </fieldset>
            {failure}
            {cancel}
          </>
        ) : (
          <>
            <p>This message and later updates will appear as new. You’ll return to {destination}.</p>
            {failure}
            <div className="confirm-actions">
              {cancel}
              <button type="button" className="btn primary" disabled={busy} onClick={() => void confirm()}>{action}</button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
