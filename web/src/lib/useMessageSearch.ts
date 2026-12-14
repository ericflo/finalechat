import { useLayoutEffect, useRef, useState } from "react";
import { api } from "./api";
import { rememberSearch, searchPosition } from "./searchMemory";
import { onBookmarkChange, onMessageRemoved, onThreadRemoved } from "./store";
import type { MessageFilters, MessageHit } from "./types";

type Results = { messages: MessageHit[]; next?: string; through?: string };
type SearchOptions = { key?: string; attempt?: number; thread?: string };
const empty: Results = { messages: [] };

// Only the full search screen restores pages from navigation history.
// An embedded list owns its results for as long as it stays mounted.
export function useMessageSearch(term: string, filters: MessageFilters, { key, attempt = 0, thread }: SearchOptions = {}) {
  const [result, setResult] = useState<Results>(empty);
  const [busy, setBusy] = useState(!!term);
  const [error, setError] = useState(false);
  const load = useRef<() => void>(() => {});
  const active = useRef<AbortController | null>(null);
  const stop = () => {
    active.current?.abort();
    active.current = null;
    setBusy(false);
  };
  useLayoutEffect(() => {
    setResult(empty);
    setError(false);
    setBusy(!!term);
    if (!term) return;
    const removed = new Set<string>();
    const deletedThreads = new Set<string>();
    const bookmarks = new Map<string, boolean>();
    const visible = (m: MessageHit) => !removed.has(m.id) && !deletedThreads.has(m.thread_id);
    const drop = () => setResult(old => ({ ...old, messages: old.messages.filter(visible) }));
    const offMessage = onMessageRemoved((_thread, id) => { removed.add(id); drop(); });
    const offThread = onThreadRemoved(id => { deletedThreads.add(id); drop(); });
    const offSave = onBookmarkChange(({ id, saved }) => { bookmarks.set(id, saved); });

    // A page with no hits can have a cursor. Restore the number of pages
    // searched, including those gaps, on a trip to a message and Back.
    const target = key ? searchPosition(key).count : 0;
    const cursors = new Set<string>();
    let pages = 0;
    let cursor: string | undefined;
    const read = async () => {
      if (active.current) return;
      active.current = new AbortController();
      const { signal } = active.current;
      const restoring = pages < target;
      setBusy(true);
      setError(false);
      try {
        do {
          const response = await api.searchMessages(term, filters, cursor, signal, thread);
          if (signal.aborted) return;
          // A server from before thread search may ignore the extra field.
          // Never show or paginate account-wide hits in a single thread.
          if (thread !== undefined && (response.thread_id !== thread || response.messages.some(m => m.thread_id !== thread))) {
            throw new Error("Unexpected message search scope");
          }
          if (response.next_cursor && cursors.has(response.next_cursor)) throw new Error("Repeated message search cursor");
          cursor = response.next_cursor;
          if (cursor) cursors.add(cursor);
          pages++;
          if (key) rememberSearch(key, term, pages, filters);
          setResult(old => {
            const seen = new Set(old.messages.map(m => m.id));
            const added = response.messages.filter(m => visible(m) && !seen.has(m.id))
              .map(m => ({ ...m, saved: bookmarks.get(m.id) ?? m.saved }));
            return { messages: [...old.messages, ...added], next: response.next_cursor, through: response.searched_through };
          });
          // A full-thread search skips empty batches until it finds a
          // match. Back should stop at the previous depth, even if paused.
          if (restoring ? pages >= target : !thread || response.messages.some(visible)) break;
        } while (cursor);
      } catch {
        if (!signal.aborted) setError(true);
      } finally {
        if (!signal.aborted) {
          active.current = null;
          setBusy(false);
        }
      }
    };
    load.current = read;
    const timer = window.setTimeout(read, 0);
    return () => {
      active.current?.abort();
      active.current = null;
      load.current = () => {};
      window.clearTimeout(timer);
      offMessage();
      offThread();
      offSave();
    };
  }, [key, term, filters, attempt, thread]);

  return { result, busy, error, loadMore: () => load.current(), stop };
}
