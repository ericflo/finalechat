import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { api, APIError } from "../lib/api";
import { dismissToast, getState, onMessageRemoved, toast } from "../lib/store";
import { dayLabel, fullDateTime, sameDay } from "../lib/time";
import type { Message } from "../lib/types";
import { capturePlace, restorePlace } from "../lib/threadPlace";
import { IconClock, IconClose, IconDown } from "./Icons";
import "./linked-message.css";

export function messagePath(thread: string, id: string) {
  return `/t/${encodeURIComponent(thread)}?m=${encodeURIComponent(id)}`;
}

// Place the beginning of a long report below the sticky header. A short
// message benefits from enough room on either side to see the conversation.
export function locateMessage(node: HTMLElement) {
  node.tabIndex = -1;
  // A persistent search list can open many hits by keyboard. Don't pull
  // focus out from under the next ArrowDown, even on a slow lookup.
  if (!document.activeElement?.closest(".thread-sidebar")) node.focus({ preventScroll: true });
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
  loadRecent?: () => void;
  loadingRecent: boolean;
  render: (message: Message, selected: boolean) => ReactNode;
  onClose: () => void;
};

type Side = "before" | "after";
type Page = { messages: Message[]; more?: string };
type Context = Record<Side, Page>;
type ContextRequest = { side: "both" } | { side: Side; anchor: string };

function boundaryDate(iso: string) {
  return <time dateTime={iso} title={fullDateTime(iso)}>{new Date(iso).toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  })}</time>;
}

async function readPage(thread: string, side: Side, anchor: string, limit: number, signal: AbortSignal): Promise<Page> {
  const params = side === "before" ? { before: anchor, limit } : { after: anchor, limit, tombstones: false as const };
  const page = await api.listMessages(thread, params, signal);
  if (page.anchor_unknown) throw new Error("Unknown message");
  const messages = page.messages.filter(m => !m.deleted && m.thread_id === thread && m.id !== anchor);
  const more = page.has_more ? messages.at(side === "before" ? 0 : -1)?.id : undefined;
  if (page.has_more && !more) throw new Error("Missing context cursor");
  return { messages, more };
}

// The window around a deep link is independent of recently loaded history.
// Mixing the two would leave a silent gap in loadOlderMessages.
export function LinkedMessage({ selected, recent, render, onClose, loadRecent, loadingRecent }: Props) {
  const { id, thread_id: thread } = selected;
  const [context, setContext] = useState<Context | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [request, setRequest] = useState<ContextRequest | null>(null);
  const [failed, setFailed] = useState<ContextRequest["side"] | null>(null);
  const removed = useRef(new Set<string>());
  const restore = useRef<"heading" | ReturnType<typeof capturePlace>>(null);
  const heading = useRef<HTMLDivElement>(null);

  useEffect(() => onMessageRemoved((owner, key) => {
    if (owner !== thread) return;
    removed.current.add(key);
    // A deleted boundary remains a valid anchor for the next request.
    const prune = (page: Page) => ({ ...page, messages: page.messages.filter(m => m.id !== key) });
    setContext(old => old && { before: prune(old.before), after: prune(old.after) });
  }), [thread]);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const { signal } = controller;
    const { side } = request;
    const read = async () => {
      if (side === "both") {
        const [before, after] = await Promise.all([
          readPage(thread, "before", id, 3, signal),
          readPage(thread, "after", id, 3, signal),
        ]);
        if (signal.aborted) return;
        restore.current = "heading";
        setContext({ before, after });
      } else {
        const page = await readPage(thread, side, request.anchor, 12, signal);
        if (signal.aborted) return;
        // Measure at completion. A reader may have scrolled away while
        // waiting, including all the way into the recent conversation.
        const list = heading.current?.closest<HTMLElement>(".messages");
        if (list && side === "before") restore.current = capturePlace(list);
        setContext(old => {
          if (!old) return old;
          const existing = old[side].messages;
          const seen = new Set(existing.map(m => m.id));
          const added = page.messages.filter(m => m.id !== id && !seen.has(m.id));
          const messages = side === "before" ? [...added, ...existing] : [...existing, ...added];
          return { ...old, [side]: { messages, more: page.more } };
        });
      }
      setRequest(null);
    };
    void read().catch(() => {
      if (signal.aborted) return;
      setFailed(side);
      if (side === "both") setExpanded(false);
      setRequest(null);
    });
    return () => controller.abort();
  }, [request, thread, id]);

  useLayoutEffect(() => {
    const anchor = restore.current;
    if (!anchor) return;
    restore.current = null;
    if (anchor === "heading") heading.current?.scrollIntoView({ block: expanded ? "center" : "start" });
    else {
      const list = heading.current?.closest<HTMLElement>(".messages");
      if (list) restorePlace(list, anchor);
    }
  }, [expanded, context]);

  const recentIds = new Set(recent.map(m => m.id));
  const nearby = (m: Message) => m.id !== id && !removed.current.has(m.id) && !recentIds.has(m.id);
  const before = expanded && context ? context.before.messages.filter(nearby) : [];
  const after = expanded && context ? context.after.messages.filter(nearby) : [];
  const pending = request?.side === "both";
  const connected = expanded && context && (!context.after.more || context.after.messages.some(m => recentIds.has(m.id)));

  const more = (side: Side) => {
    const page = context?.[side];
    const anchor = page?.more;
    if (!expanded || !anchor || (side === "after" && connected)) return null;
    const end = (after.at(-1) ?? selected).created_at;
    const retry = failed === side;
    return (
      <button type="button" className="linked-more" data-side={side} disabled={!!request || loadingRecent}
        aria-label={side === "before" ? retry ? "Retry loading earlier messages" : "Show earlier messages" : undefined}
        onClick={() => { setFailed(null); setRequest({ side, anchor }); }}>
        {request?.side === side ? <span className="spinner" aria-hidden /> : <IconDown aria-hidden />}
        <span>{retry ? "Retry" : side === "before" ? "Earlier" : "Read after"}{side === "after" && boundaryDate(end)}</span>
      </button>
    );
  };

  const neighbor = (m: Message, index: number, list: Message[]) => (
    <div key={m.id} className="linked-neighbor">
      {!sameDay(m.created_at, list[index - 1]?.created_at ?? selected.created_at) && <div className="day-divider">{dayLabel(m.created_at)}</div>}
      {render(m, false)}
    </div>
  );

  return (
    <section className="linked-message" aria-label="Selected archived message">
      {more("before")}
      {before.map(neighbor)}
      <div className="linked-heading" ref={heading}>
        <IconClock aria-hidden />
        <div>
          <h2>Selected message</h2>
          <time dateTime={selected.created_at}>{fullDateTime(selected.created_at)}</time>
        </div>
        <button type="button" className="btn small" aria-expanded={expanded} onClick={() => {
          setFailed(null);
          setRequest(!expanded && !context ? { side: "both" } : null);
          restore.current = context ? "heading" : null;
          setExpanded(!expanded);
        }}>
          {pending ? "Cancel" : expanded ? "Hide context" : failed === "both" ? "Retry" : "Show context"}
        </button>
        <button type="button" className="icon-btn" title="Return to recent conversation" aria-label="Return to recent conversation" onClick={onClose}><IconClose /></button>
      </div>
      {pending && <p role="status">Loading nearby messages…</p>}
      {failed === "both" && <p role="alert">Couldn’t load nearby messages.</p>}
      {expanded && context && !before.length && !after.length && <p role="status">No additional messages nearby.</p>}
      {render(selected, true)}
      {after.map(neighbor)}
      <div className="linked-gap">
        {more("after")}
        <div className="linked-end"><span>Recent<span> conversation</span></span></div>
        {!connected && loadRecent && recent[0] && (
          <button type="button" className="linked-more" data-side="before"
            disabled={loadingRecent || !!request} onClick={loadRecent}>
            <span>Read before{boundaryDate(recent[0].created_at)}</span>
            {loadingRecent ? <span className="spinner" aria-hidden /> : <IconDown aria-hidden />}
          </button>
        )}
      </div>
    </section>
  );
}
