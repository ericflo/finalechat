import { createContext, useContext, useEffect, useRef, useState } from "react";
import { goBack, historyEntryKey } from "../lib/router";
import { markUnread, onMessageRemoved, toast } from "../lib/store";
import { fullDateTime } from "../lib/time";
import type { Message } from "../lib/types";
import { Sheet } from "./Common";
import { IconUnread } from "./Icons";
import "./mark-unread.css";

export const ChooseUnread = createContext<((message: Message) => void) | null>(null);

export function MarkUnreadButton({ message }: { message: Message }) {
  const choose = useContext(ChooseUnread);
  if (!choose) return null;
  return (
    <button className="message-action mark-unread" type="button" title="Mark unread from here"
      aria-label="Mark unread from here" aria-haspopup="dialog" onClick={() => choose(message)}>
      <IconUnread aria-hidden />
    </button>
  );
}

export function MarkUnreadSheet({ message, backTo, onClose }: {
  message: Message; backTo: "/" | "/saved" | "/search"; onClose: () => void;
}) {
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
  const excerpt = message.body.trim() || message.attachments?.map(a => a.filename).join(", ");
  return (
    <Sheet label="Mark unread from here" onClose={() => { if (!busy) onClose(); }}>
      <div className="confirm unread-confirm">
        <h2>Mark unread from here?</h2>
        <div className="unread-excerpt">
          <time dateTime={message.created_at}>{fullDateTime(message.created_at)}</time>
          {excerpt && <div dir="auto">{excerpt.slice(0, 512)}</div>}
        </div>
        <p>This message and later updates will appear as new. You’ll return to {destination}.</p>
        {error && <p role="alert">{error}</p>}
        <div className="confirm-actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void confirm()}>
            {busy ? "Marking…" : error ? "Retry" : "Mark unread"}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
