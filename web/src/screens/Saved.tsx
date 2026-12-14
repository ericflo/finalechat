import { useResultReader } from "../components/ResultReader";
import { useLayoutEffect, useRef, useState } from "react";
import { useSearchShortcut } from "../lib/useSearchShortcut";
import { MessageFilterBar, MessageResults } from "../components/MessageResults";
import { Link } from "../components/Common";
import { IconBookmark, IconClose, IconSearch } from "../components/Icons";
import { TopBar } from "../components/TopBar";
import { api } from "../lib/api";
import { historyEntryKey } from "../lib/router";
import { rememberSearch, searchPosition } from "../lib/searchMemory";
import { onBookmarkChange, onMessageRemoved, onThreadRemoved, useStore } from "../lib/store";
import type { MessageFilters, SavedMessage } from "../lib/types";

type Results = { term: string; filters?: MessageFilters; thread: string | null; messages: SavedMessage[]; next_cursor?: string };
const empty: Results = { term: "", thread: null, messages: [] };

export function SavedScreen({ thread }: { thread: string | null }) {
  const user = useStore(s => s.user && s.user.id);
  const title = useStore(s => thread ? s.threads[thread]?.title : "");
  const [key] = useState(historyEntryKey);
  const [query, setQuery] = useState(() => searchPosition(key).query);
  const [filters, setFilters] = useState(() => searchPosition(key).filters);
  const filtered = filters.from || filters.with_files;
  const search = useRef<HTMLInputElement>(null);
  const term = query.trim();
  const [page, setPage] = useState<Results>(empty);
  const result = page.term === term && page.thread === thread && page.filters === filters ? page : empty;
  const reader = useResultReader(result.messages);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const load = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    const previous = searchPosition(key);
    if (previous.query !== query || previous.filters !== filters) {
      const same = previous.query.trim() === term && previous.filters === filters;
      rememberSearch(key, query, same ? previous.count : 0, filters);
    }
  }, [key, query, term, filters]);
  useSearchShortcut(search);

  useLayoutEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const removed = new Set<string>();
    const deletedThreads = new Set<string>();
    const visible = (m: SavedMessage) => !removed.has(m.id) && !deletedThreads.has(m.thread_id);
    const drop = () => setPage(old => ({ ...old, messages: old.messages.filter(visible) }));
    const remove = (_thread: string, id: string) => { removed.add(id); drop(); };
    const offMessage = onMessageRemoved(remove);
    const offThread = onThreadRemoved(id => { deletedThreads.add(id); drop(); });
    const offBookmark = onBookmarkChange(change => {
      if (thread && thread !== change.thread) return;
      if (!change.saved) remove(change.thread, change.id);
      else {
        // Include the new save without pushing the last visible row off
        // the end of a multi-page list. Debounce a burst of changes.
        const previous = searchPosition(key);
        rememberSearch(key, previous.query, previous.count + 1, filters);
        setRevision(value => value + 1);
      }
    });

    // A live refresh leaves existing rows in place until it succeeds.
    setPage(old => old.term === term && old.thread === thread && old.filters === filters ? old : empty);
    setError(false);
    setLoading(true);
    const read = async (cursor?: string) => {
      setLoading(true);
      setError(false);
      try {
        const target = cursor ? 0 : searchPosition(key).count;
        const messages: SavedMessage[] = [];
        let next = cursor;
        do {
          // Refill to the old depth on Back, in larger batches when possible.
          // Always read fresh data, including after edits in a different tab.
          const limit = Math.min(100, Math.max(40, target - messages.length));
          const response = await api.savedMessages(thread, term, filters, next, signal, limit);
          if (signal.aborted) return;
          messages.push(...response.messages);
          if (next && next === response.next_cursor) throw new Error("Repeated saved messages cursor");
          next = response.next_cursor;
        } while (next && messages.length < target);
        load.current = () => void read(next);
        setPage(old => {
          const previous = cursor ? old.messages : [];
          const seen = new Set(previous.map(m => m.id));
          return {
            term, thread, filters,
            messages: [...previous, ...messages.filter(m => visible(m) && !seen.has(m.id))],
            next_cursor: next,
          };
        });
      } catch {
        if (!signal.aborted) setError(true);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    };
    load.current = () => void read();
    const delay = revision ? 180 : term && !searchPosition(key).count ? 200 : 0;
    const timer = window.setTimeout(() => load.current(), delay);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      offBookmark();
      offThread();
      offMessage();
    };
  }, [key, term, thread, user, revision, filters]);

  useLayoutEffect(() => {
    if (!loading && !error && result !== empty) rememberSearch(key, query, result.messages.length, filters);
  }, [key, query, result, loading, error, filters]);

  const clear = () => {
    setQuery("");
    search.current?.focus();
  };
  return (
    <div className="page saved-page" data-scoped={!!thread || undefined}>
      <TopBar title="Saved messages" backTo={thread ? `/t/${encodeURIComponent(thread)}` : "/"}
        subtitle={thread ? title || result.messages[0]?.title || "This thread" : "All threads · Newest saves first"}
        right={<>{reader.button}{thread && <Link href="/saved" className="btn small">Show all</Link>}</>}
        below={
          <div className="saved-search">
            <div className="search">
              <IconSearch aria-hidden />
              <input ref={search} type="search" dir="auto" value={query} maxLength={200}
                aria-keyshortcuts="Control+k Meta+k ArrowDown" aria-description="Down Arrow moves to the first result."
                aria-label="Search saved messages" placeholder="Search text, threads and files"
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => { if (e.key === "Escape" && !e.nativeEvent.isComposing) query ? clear() : e.currentTarget.blur(); }} />
              {query && <button type="button" aria-label="Clear search" onClick={clear}><IconClose aria-hidden /></button>}
            </div>
            <MessageFilterBar filters={filters} onChange={next => {
              setFilters(next);
              window.scrollTo(0, 0);
            }} />
          </div>
        } />
      <main className="page-body" aria-label="Saved messages" aria-busy={loading}
        data-scroll-pending={loading && !result.messages.length ? "" : undefined}>
        {result.messages.length > 0 && (
          <MessageResults reader={reader} messages={result.messages} term={term} showFiles={filters.with_files} singleThread={!!thread} />
        )}
        {loading && <div className="saved-status" role="status">Loading saved messages…</div>}
        {error && <p role="alert" className="saved-status">Couldn’t load saved messages.</p>}
        {!loading && (error || result.next_cursor) &&
          <button className="btn block" type="button" onClick={() => load.current()}>{error ? "Retry" : "Load more"}</button>}
        {!loading && !error && !result.messages.length && !result.next_cursor && (
          <div className="empty" role="status">
            <div className="glyph"><IconBookmark aria-hidden /></div>
            <h2>{term || filtered ? "No matching messages" : thread ? "Nothing saved in this thread" : "Keep a message handy"}</h2>
            {filtered ? <button type="button" className="btn" onClick={() => setFilters({})}>Clear filters</button> :
              term ? <button type="button" className="btn" onClick={clear}>Clear search</button> :
              <p>Use the bookmark on a message or tap its time and choose Save message. Saved messages stay here when you archive a thread.</p>}
          </div>
        )}
      </main>
    </div>
  );
}
