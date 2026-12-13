import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { threadTitle } from "../lib/inbox";
import type { Thread } from "../lib/types";
import { changeThreads, markUnread, toast, updateThread } from "../lib/store";
import { IconArchive, IconBell, IconBellOff, IconCheck, IconEdit, IconTrash, IconUnread } from "./Icons";
import { StarAction } from "./ThreadStar";
import { ThreadCopies } from "./ThreadCopies";
import "./thread-entry.css";

/** The row might be removed while an action sheet still holds focus.
 * Remember its position before removal and wait until the sheet releases it. */
export function restoreRowFocus(link: HTMLElement) {
  const root = link.closest(".inbox, .thread-sidebar");
  if (!root) return;
  const links = () => Array.from(root.querySelectorAll<HTMLElement>("a.thread-row, a.sidebar-row"));
  const index = links().indexOf(link);
  const href = link.getAttribute("href");
  return () => {
    requestAnimationFrame(() => {
      if (!root.isConnected || document.activeElement !== document.body) return;
      const list = links();
      const next = list.find(a => a.getAttribute("href") === href) ?? list[index] ?? list.at(-1)
        ?? root.querySelector<HTMLInputElement>(".search input");
      next?.focus({ preventScroll: true });
      next?.scrollIntoView({ block: "nearest" });
    });
  };
}

export function useThreadRowFocus() {
  const row = useRef<HTMLDivElement>(null);
  // A star can move this link to another group after the sheet has closed.
  useLayoutEffect(() => {
    const entry = row.current;
    if (!entry) return;
    return () => {
      const link = entry.querySelector("a");
      if (link && entry.contains(document.activeElement)) restoreRowFocus(link)?.();
    };
  }, []);
  return row;
}

// The browser handles the drag, momentum, scroll snapping and cancellation.
// Only mount the actions for the row being revealed, even in a long inbox.
export function ThreadEntry({ thread, children }: { thread: Thread; children: ReactNode }) {
  const row = useThreadRowFocus();
  const actions = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const focusOnOpen = useRef(false);
  useLayoutEffect(() => {
    if (open && focusOnOpen.current) actions.current?.querySelector("button")?.focus({ preventScroll: true });
    focusOnOpen.current = false;
  }, [open]);
  const close = () => {
    const el = row.current;
    if (!el) return;
    if (actions.current?.contains(document.activeElement)) el.querySelector("a")?.focus({ preventScroll: true });
    el.scrollLeft = 0;
    setOpen(false);
  };
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!row.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  }, [open]);
  return (
    <div className="thread-entry" ref={row}
      onScroll={event => setOpen(event.currentTarget.scrollLeft > 0)}
      onKeyDown={event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
        const el = event.currentTarget;
        if (open && event.key === "Escape") {
          event.preventDefault();
          close();
        } else if (event.key === "ArrowRight" && !actions.current?.contains(event.target as Node)) {
          event.preventDefault();
          el.scrollLeft = el.scrollWidth;
          if (open) actions.current?.querySelector("button")?.focus({ preventScroll: true });
          else {
            focusOnOpen.current = true;
            setOpen(true);
          }
        } else if (open && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
          event.preventDefault();
          const buttons = Array.from(actions.current!.querySelectorAll("button"));
          const at = buttons.findIndex(button => button === event.target);
          if (event.key === "ArrowLeft" && at <= 0) close();
          else buttons[at + (event.key === "ArrowLeft" ? -1 : 1)]?.focus({ preventScroll: true });
        }
      }}>
      <div className="thread-front" data-preview-thread={thread.id} onClickCapture={event => {
        if (!open || event.detail === 0) return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}>
        {children}
      </div>
      <div ref={actions} className="thread-quick" role={open ? "group" : undefined} aria-label={`Quick actions for ${threadTitle(thread)}`}
        inert={!open} onClickCapture={event => {
          // A disabled button loses focus as soon as its request begins.
          if (event.detail === 0) row.current?.querySelector("a")?.focus({ preventScroll: true });
        }}>
        {open && <InboxActions thread={thread} onClose={close} />}
      </div>
    </div>
  );
}

type ActionsProps = {
  thread: Thread;
  onClose: () => void;
  current?: boolean;
  onPanel?: (panel: "edit" | "delete") => void;
};

export function InboxActions({ thread: t, onClose, onPanel, current }: ActionsProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const quick = !onPanel;
  const run = async (action: () => Promise<unknown>, message: string, undo?: () => Promise<void>) => {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await action();
      onClose();
      toast(message, "success", undo ? {
        label: "Undo",
        onClick: () => void undo().catch(e => toast(e.message, "error")),
      } : undefined);
    } catch (e) {
      setBusy(false);
      const message = e instanceof Error ? e.message : "Couldn’t update this thread. Try again.";
      if (quick) toast(message, "error");
      else setError(message);
    }
  };
  const archived = !!t.archived_at;
  return (
    <>
      {error && <p role="alert">{error}</p>}
      <div className={quick ? "quick-buttons" : "thread-tools"}>
        {/* The open conversation automatically marks itself read. Leave
            archiving and deleting it to its own session-aware menu. */}
        {!current && (t.unread_count > 0 ? (
          <button type="button" className="item" disabled={busy}
            aria-label="Mark as read" onClick={() => void run(async () => {
              const result = await changeThreads([t.id], { mark_read: true });
              if (result.error) throw new Error(result.error);
            }, "Marked as read")}>
            <IconCheck /> {quick ? "Read" : "Mark as read"}
          </button>
        ) : t.preview_sender && (
          <button type="button" className="item" disabled={busy}
            aria-label="Mark as unread" onClick={() => void run(() => markUnread(t.id), archived ? "Marked as unread in Archive" : "Marked as unread")}>
            <IconUnread /> {quick ? "Unread" : "Mark as unread"}
          </button>
        ))}
        <StarAction thread={t} disabled={busy} onClose={onClose} compact={quick} />
        {onPanel && (
          <button type="button" className="item" disabled={busy} onClick={() => void run(
            () => updateThread(t.id, { muted: !t.muted }), t.muted ? "Notifications on" : "Thread muted",
            () => updateThread(t.id, { muted: t.muted }),
          )}>
            {t.muted ? <IconBell /> : <IconBellOff />} {t.muted ? "Unmute" : "Mute notifications"}
          </button>
        )}
        {!current && <button type="button" className="item" disabled={busy} onClick={() => void run(
          () => updateThread(t.id, { archived: !archived }), archived ? "Thread restored" : "Thread archived",
          () => updateThread(t.id, { archived }),
        )}>
          <IconArchive /> {archived ? "Unarchive" : "Archive"}
        </button>}
        {onPanel && (
          <>
            <button type="button" className="item" disabled={busy} onClick={() => onPanel("edit")}>
              <IconEdit /> Edit title and summary
            </button>
            <ThreadCopies thread={t} />
          </>
        )}
      </div>
      {!current && onPanel && (
        <>
          <hr />
          <button type="button" className="item danger" disabled={busy} onClick={() => onPanel("delete")}>
            <IconTrash /> Delete thread
          </button>
        </>
      )}
    </>
  );
}
