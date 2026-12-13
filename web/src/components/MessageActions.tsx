import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { messageQuote, selectedPassage } from "../lib/messageQuote";
import { BookmarkButton, useBookmark } from "./BookmarkButton";
import { goBack, historyEntryKey } from "../lib/router";
import { markUnread, onMessageRemoved, toast } from "../lib/store";
import { fullDateTime, shortTime } from "../lib/time";
import type { Message, Thread } from "../lib/types";
import { CopyButton, ManualCopy, Sheet } from "./Common";
import { IconBolt, IconBookmark, IconCheck, IconClose, IconLink, IconMore, IconRepeat, IconReply, IconUnread } from "./Icons";
import { InspectMessage } from "./InspectMessage";
import { messagePath } from "./LinkedMessage";
import "./message-actions.css";

type Reply = { onReply: (quote: string, messageId: string) => void; label: string; fallback: string };
type MessageCopy = { text: string; label: string };
type Reuse = (text: string) => void;
type Tools = { message: Message; copy?: MessageCopy; inspectThread?: Thread; delivery?: string; reuse?: Reuse };
export type MessageMenu = Tools & { mode: "more" | "unread"; selection?: string; reply?: { label: string; run: () => void } };
type Open = (menu: MessageMenu) => void;
const Actions = createContext<{ direct: boolean; open: Open; reuse: Reuse } | null>(null);

// Use the same pointer rule as the hover toolbar. A single subscription
// covers the transcript, including archived messages and changes of input.
const pointer = matchMedia("(hover: hover) and (pointer: fine) and (not (any-pointer: coarse))");
const subscribe = (changed: () => void) => {
  pointer.addEventListener("change", changed);
  return () => pointer.removeEventListener("change", changed);
};
const directActions = () => pointer.matches;

export function MessageActionProvider({ open, reuse, children }: { open: Open; reuse: Reuse; children: ReactNode }) {
  const direct = useSyncExternalStore(subscribe, directActions);
  const value = useMemo(() => ({ direct, open, reuse }), [direct, open, reuse]);
  return <Actions.Provider value={value}>{children}</Actions.Provider>;
}

function Copies({ message, copy, onResult }: Tools & { onResult?: (fallback: string | null) => void }) {
  const link = location.origin + messagePath(message.thread_id, message.id);
  const feedback = (text: string) => onResult && ((ok: boolean) => onResult(ok ? null : text));
  return (
    <>
      {copy && (
        <CopyButton {...copy} className={onResult ? "item" : "message-action message-copy"} showLabel={!!onResult}
          confirmation={onResult ? "Copied to clipboard" : undefined} onResult={feedback(copy.text)} />
      )}
      <CopyButton text={link} className={onResult ? "item" : "message-action message-link"}
        label="Copy message link" icon={<IconLink aria-hidden />} confirmation="Link copied. Only your account can open it."
        showLabel={!!onResult} onResult={feedback(link)} />
    </>
  );
}

function MenuButton({ open, reply, author, flag, ...tools }: Tools & { open: Open; reply?: Reply; author?: string; flag?: boolean }) {
  const { message, delivery } = tools;
  const saved = useBookmark(message.id, message.saved);
  const time = fullDateTime(message.created_at);
  const description = [author, message.importance === "important" && "Important", time, delivery].filter(Boolean).join(" · ");
  return (
    <button type="button" className="message-action message-more" aria-label="More message actions"
      aria-description={saved ? "Saved · " + description : description}
      title={description} aria-haspopup="dialog"
      data-reply={reply ? message.id : undefined} onMouseDown={e => e.preventDefault()} onClick={e => {
        // Opening a modal moves focus. Capture any selected passage first.
        const selection = selectedPassage(e.currentTarget);
        const quote = reply && messageQuote(e.currentTarget, reply.fallback, selection);
        open({ ...tools, mode: "more", selection, message: { ...message, saved },
          reply: reply && quote ? { label: reply.label, run: () => reply.onReply(quote, message.id) } : undefined });
      }}>
      <span>
        {author && <bdi>{author}</bdi>}
        {flag && <IconBolt className="important-mark" aria-hidden />}
        {delivery && <IconCheck className="delivery-check" aria-hidden />}
        {saved && <IconBookmark className="saved-mark" aria-hidden fill="currentColor" />}
        {(!author || (!saved && !flag)) && <IconMore aria-hidden />}
      </span>
      <time dateTime={message.created_at}>{shortTime(message.created_at)}</time>
    </button>
  );
}

export function MessageFooter({ m, author, quickActions, showMeta, inspectThread, copy, reply, detail, receipt, delivery }: {
  m: Message; author?: string; quickActions?: boolean; showMeta: boolean; inspectThread?: Thread; copy?: MessageCopy;
  reply?: Reply; detail?: ReactNode; receipt?: ReactNode; delivery?: string;
}) {
  const actions = useContext(Actions);
  // The transcript uses its byline as a single menu target on every
  // device, leaving the full remaining width for the message.
  const menu = actions && (!actions.direct || !!author);
  const outgoing = m.sender === "user";
  const terminal = outgoing && m.origin === "token";
  const bookmark = <BookmarkButton id={m.id} saved={m.saved} />;
  const reuse = outgoing && copy ? actions?.reuse : undefined;
  const tools = { message: m, copy, inspectThread, delivery, reuse };
  const menuButton = menu && (
    <MenuButton {...tools} author={author || (terminal ? "Terminal" : undefined)}
      flag={!!author && quickActions && m.importance === "important"} open={actions.open} reply={reply} />
  );
  const replyButton = reply && (
    <button type="button" className="message-action labeled" data-reply={m.id} aria-label={reply.label}
      title="Reply to the message or selected text" onMouseDown={e => e.preventDefault()}
      onClick={e => {
        const quote = messageQuote(e.currentTarget, reply.fallback);
        if (!quote) return;
        window.getSelection()?.removeAllRanges();
        reply.onReply(quote, m.id);
      }}>
      <IconReply aria-hidden /> Reply
    </button>
  );
  const reuseButton = reuse && (
    <button type="button" className="message-action message-reuse" aria-label="Reuse text"
      title="Add this message or selected text to your draft" onMouseDown={e => e.preventDefault()}
      onClick={e => {
        const text = selectedPassage(e.currentTarget) || m.body;
        window.getSelection()?.removeAllRanges();
        reuse(text);
      }}>
      <IconRepeat aria-hidden />
    </button>
  );
  const meta = (
    <div className={`msg-meta${showMeta ? "" : " intermediate"}`} title={fullDateTime(m.created_at)}>
      {showMeta && detail}
      {!menu && <>
        {terminal && <span>Terminal</span>}
        {delivery && <span className="delivery-check" role="img" aria-label={delivery} title={delivery}><IconCheck aria-hidden /></span>}
        <time dateTime={m.created_at}>{shortTime(m.created_at)}</time>
      </>}
    </div>
  );
  return (
    <div className="message-footer">
      {receipt}
      {!outgoing && meta}
      <div role="group" aria-label="Message actions" aria-description={m.body.slice(0, 160) || m.attachments?.[0]?.filename} className="message-actions">
        {menu && actions.direct && quickActions ? (
          <div className="message-byline">
            {menuButton}
            <div className="byline-tools">
              {bookmark}
              {replyButton}
              {reuseButton}
              <Copies {...tools} />
            </div>
          </div>
        ) : menuButton || (
          <>
            {!outgoing && bookmark}
            {replyButton}
            {reuseButton}
            <Copies {...tools} />
            {actions && !outgoing && (
              <button className="message-action mark-unread" type="button" title="Mark unread from here"
                aria-label="Mark unread from here" aria-haspopup="dialog" onClick={() => actions.open({ ...tools, mode: "unread" })}>
                <IconUnread aria-hidden />
              </button>
            )}
            {inspectThread && <InspectMessage message={m} thread={inspectThread} />}
            {outgoing && bookmark}
          </>
        )}
      </div>
      {outgoing && meta}
    </div>
  );
}

export function MessageActionSheet({ menu, backTo, onClose }: {
  menu: MessageMenu; backTo: "/" | "/saved" | "/search" | "/board"; onClose: () => void;
}) {
  const { message, inspectThread, mode, selection } = menu;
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

  const copied = (text: string | null) => {
    if (!present.current || tools.current?.disabled) return;
    if (text === null) onClose();
    else setManual(text);
  };
  const compose = () => {
    // Restore document scroll before focusing the composer, while
    // still in this tap so the phone keyboard can open.
    flushSync(onClose);
    window.getSelection()?.removeAllRanges();
    if (menu.reuse) menu.reuse(selection || message.body);
    else menu.reply?.run();
  };
  const destination = backTo === "/board" ? "the watchlist" : backTo === "/saved" ? "Saved" : backTo === "/search" ? "search results" : "the inbox";
  const excerpt = selection || menu.copy?.text.trim() || message.body.trim() || message.attachments?.map(a => a.filename).join(", ");
  const more = mode === "more";
  const label = more ? "Message actions" : "Mark unread from here";
  const cancel = <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>;
  const action = busy ? "Marking…" : error ? "Retry" : more ? "Mark unread from here" : "Mark unread";
  const failure = error && <p role="alert">{error}</p>;
  return (
    <Sheet label={label} onClose={() => { if (!busy) onClose(); }}>
      <div className={more ? "message-options menu" : "confirm message-options"}>
        {more ? (
          <header>
            <div>
              <h2>{selection ? "Selected text" : label}</h2>
              <time dateTime={message.created_at}>{fullDateTime(message.created_at)}</time>
              {message.importance === "important" && <span className="important-chip">Important</span>}
              {menu.delivery && <span className="delivery-detail"><IconCheck aria-hidden />{menu.delivery}</span>}
            </div>
            <button type="button" className="icon-btn" aria-label="Cancel" disabled={busy} onClick={onClose}>
              <IconClose aria-hidden />
            </button>
          </header>
        ) : <h2>{label}?</h2>}
        <div className="message-action-preview">
          {!more && <time dateTime={message.created_at}>{fullDateTime(message.created_at)}</time>}
          {excerpt && <div dir="auto">{excerpt.slice(0, 512)}</div>}
          {selection && manual === null && !busy && (
            <CopyButton text={selection} className="copy-selection" label="Copy selection"
              confirmation="Selection copied" onResult={ok => copied(ok ? null : selection)}>
              Copy
            </CopyButton>
          )}
        </div>
        {manual !== null ? (
          <ManualCopy text={manual} backLabel="Back to actions" onBack={() => {
            setManual(null);
            requestAnimationFrame(() => tools.current?.querySelector("button")?.focus());
          }} />
        ) : more ? (
          <>
            <fieldset ref={tools} disabled={busy}>
              {menu.reply && (
                <button type="button" className="item" aria-label={menu.reply.label} onClick={compose}><IconReply aria-hidden /> Reply</button>
              )}
              {menu.reuse && (
                <button type="button" className="item" onClick={compose}>
                  <IconRepeat aria-hidden /> {selection ? "Use selection" : "Reuse text"}
                </button>
              )}
              <BookmarkButton id={message.id} saved={message.saved} onChoose={onClose} />
              <Copies {...menu} onResult={copied} />
              {inspectThread && <InspectMessage message={message} thread={inspectThread} showLabel />}
              {message.sender !== "user" && (
                <button className="item unread-from" type="button" aria-label={action} aria-describedby="unread-destination" onClick={() => void confirm()}>
                  <IconUnread aria-hidden />
                  <span className="item-text">{action}<small id="unread-destination">Return to {destination}.</small></span>
                </button>
              )}
            </fieldset>
            {failure}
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
