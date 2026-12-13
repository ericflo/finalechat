import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { api, APIError } from "../lib/api";
import { dismissToast, getState, onMessageRemoved, toast } from "../lib/store";
import { dayLabel, fullDateTime, sameDay } from "../lib/time";
import type { Message } from "../lib/types";
import { CopyButton } from "./Common";
import { IconClock, IconClose, IconLink } from "./Icons";
import "./linked-message.css";

export function messagePath(thread: string, id: string) {
  return `/t/${encodeURIComponent(thread)}?m=${encodeURIComponent(id)}`;
}

export function MessageLink({ message }: { message: Message }) {
  return <CopyButton text={location.origin + messagePath(message.thread_id, message.id)} className="message-action message-link"
    label="Copy message link" icon={<IconLink aria-hidden />} confirmation="Link copied. Only your account can open it." />;
}

// Place the beginning of a long report below the sticky header. A short
// message benefits from enough room on either side to see the conversation.
export function locateMessage(node: HTMLElement) {
  node.tabIndex = -1;
  node.focus({ preventScroll: true });
  const tall = node.offsetHeight > innerHeight * .6;
  node.scrollIntoView({ block: tall ? "start" : "center" });
}

// A shared URL can point outside the loaded page. Fetch just that row, and
// keep a late response from restoring a deleted message or a previous link.
export function useLinkedMessage(thread: string, id: string | null) {
  const [result, setResult] = useState<Message | null>(null);
  useEffect(() => {
    setResult(null);
    if (!id) return;
    const controller = new AbortController();
    const { signal } = controller;
    let notice: number | undefined;
    const clear = () => {
      controller.abort();
      if (notice !== undefined) dismissToast(notice);
    };
    const unsubscribe = onMessageRemoved((owner, key) => {
      if (owner !== thread || key !== id) return;
      clear();
      setResult(null);
    });
    const lookup = async () => {
      if (signal.aborted) return;
      try {
        const { message } = await api.getMessage(id, signal);
        if (signal.aborted) return;
        if (message.deleted || message.thread_id !== thread || message.id !== id) throw new Error("Unknown message");
        setResult(message);
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof APIError && (error.status === 0 || error.status >= 500)) {
          const cached = getState().messages[thread]?.find(m => m.id === id && !m.deleted);
          if (cached) setResult(cached);
          else notice = toast("Couldn’t load the linked message.", "error", { label: "Retry", onClick: () => void lookup() });
        } else {
          notice = toast("This message is no longer available in this thread.", "error");
        }
      }
    };
    void lookup();
    return () => { clear(); unsubscribe(); };
  }, [thread, id]);
  return result?.id === id && result.thread_id === thread ? result : null;
}

type Props = {
  selected: Message;
  recent: Message[];
  render: (message: Message, selected: boolean) => ReactNode;
  onClose: () => void;
};

type Context = { before: Message[]; after: Message[] };

// A short window around a deep link lives independently of the chronological
// history. Mixing the two would leave a silent gap in loadOlderMessages.
export function LinkedMessage({ selected, recent, render, onClose }: Props) {
  const { id, thread_id: thread } = selected;
  const [context, setContext] = useState<Context | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [failed, setFailed] = useState(false);
  const removed = useRef(new Set<string>());
  const restore = useRef(false);
  const heading = useRef<HTMLDivElement>(null);

  useEffect(() => onMessageRemoved((owner, key) => {
    if (owner !== thread) return;
    removed.current.add(key);
    const keep = (m: Message) => m.id !== key;
    setContext(old => old && { before: old.before.filter(keep), after: old.after.filter(keep) });
  }), [thread]);

  useEffect(() => {
    if (!expanded || context) return;
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.all([
      api.listMessages(thread, { before: id, limit: 3 }, signal),
      api.listMessages(thread, { after: id, limit: 3 }, signal),
    ]).then(([older, newer]) => {
      if (signal.aborted) return;
      if (newer.anchor_unknown) throw new Error("Unknown message");
      const keep = (m: Message) => !m.deleted && m.thread_id === thread && m.id !== id && !removed.current.has(m.id);
      restore.current = true;
      setContext({ before: older.messages.filter(keep), after: newer.messages.filter(keep) });
    }).catch(() => {
      if (signal.aborted) return;
      setFailed(true);
      setExpanded(false);
    });
    return () => controller.abort();
  }, [expanded, context, thread, id]);

  useLayoutEffect(() => {
    if (!restore.current) return;
    restore.current = false;
    heading.current?.scrollIntoView({ block: expanded ? "center" : "start" });
  }, [expanded, context]);

  const recentIds = new Set(recent.map(m => m.id));
  const nearby = (list: Message[]) => list.filter(m => !recentIds.has(m.id));
  const before = expanded && context ? nearby(context.before) : [];
  const after = expanded && context ? nearby(context.after) : [];
  const pending = expanded && !context;

  const neighbor = (m: Message, index: number, list: Message[]) => (
    <div key={m.id} className="linked-neighbor">
      {!sameDay(m.created_at, list[index - 1]?.created_at ?? selected.created_at) && <div className="day-divider">{dayLabel(m.created_at)}</div>}
      {render(m, false)}
    </div>
  );

  return (
    <section className="linked-message" aria-label="Selected archived message">
      {before.map(neighbor)}
      <div className="linked-heading" ref={heading}>
        <IconClock aria-hidden />
        <div>
          <h2>Selected message</h2>
          <time dateTime={selected.created_at}>{fullDateTime(selected.created_at)}</time>
        </div>
        <button type="button" className="btn small" aria-expanded={expanded} onClick={() => {
          setFailed(false);
          restore.current = !!context;
          setExpanded(!expanded);
        }}>
          {pending ? "Cancel" : expanded ? "Hide context" : failed ? "Retry" : "Show context"}
        </button>
        <button type="button" className="icon-btn" title="Return to recent conversation" aria-label="Return to recent conversation" onClick={onClose}><IconClose /></button>
      </div>
      {pending && <p role="status">Loading nearby messages…</p>}
      {failed && <p role="alert">Couldn’t load nearby messages.</p>}
      {expanded && context && !before.length && !after.length && <p role="status">No additional messages nearby.</p>}
      {render(selected, true)}
      {after.map(neighbor)}
      <div className="linked-end">Recent conversation</div>
    </section>
  );
}
