import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BookmarkButton } from "../components/BookmarkButton";
import { Avatar, Link } from "../components/Common";
import { IconAttach, IconBookmark, IconClose, IconSearch } from "../components/Icons";
import { messagePath } from "../components/LinkedMessage";
import { TopBar } from "../components/TopBar";
import { api } from "../lib/api";
import { historyEntryKey } from "../lib/router";
import { rememberSearch, searchPosition } from "../lib/searchMemory";
import { onBookmarkChange, onMessageRemoved, onThreadRemoved, useStore } from "../lib/store";
import { fullDateTime, relativeTime, useNow } from "../lib/time";
import type { SavedMessage } from "../lib/types";
import "./saved.css";

type Results = { term: string; thread: string | null; messages: SavedMessage[]; next_cursor?: string };
const empty: Results = { term: "", thread: null, messages: [] };

export function SavedScreen({ thread }: { thread: string | null }) {
  const user = useStore(s => s.user && s.user.id);
  const title = useStore(s => thread ? s.threads[thread]?.title : "");
  const [key] = useState(historyEntryKey);
  const [query, setQuery] = useState(() => searchPosition(key).query);
  const search = useRef<HTMLInputElement>(null);
  const term = query.trim();
  const [page, setPage] = useState<Results>(empty);
  const result = page.term === term && page.thread === thread ? page : empty;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const load = useRef<() => void>(() => {});
  const now = useNow(60000);

  useLayoutEffect(() => {
    const previous = searchPosition(key);
    if (previous.query !== query) {
      rememberSearch(key, query, previous.query.trim() === term ? previous.count : 0);
    }
  }, [key, query, term]);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      search.current?.focus();
      search.current?.select();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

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
        rememberSearch(key, previous.query, previous.count + 1);
        setRevision(value => value + 1);
      }
    });

    // A live refresh leaves existing rows in place until it succeeds.
    setPage(old => old.term === term && old.thread === thread ? old : empty);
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
          const response = await api.savedMessages(thread, term, next, signal, limit);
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
            term, thread,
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
  }, [key, term, thread, user, revision]);

  useLayoutEffect(() => {
    if (!loading && !error && result !== empty) rememberSearch(key, query, result.messages.length);
  }, [key, query, result, loading, error]);

  const clear = () => {
    setQuery("");
    search.current?.focus();
  };
  const match = useMemo(() => term ? new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu") : null, [term]);
  const highlight = (text: string, compact = false) => {
    const hit = match?.exec(text);
    if (!hit) return text;
    const before = text.slice(0, hit.index);
    // Keep a late match visible even in a narrow title or a long filename.
    const prefix = compact && before.length > 12 ? "…" + Array.from(before).slice(-10).join("") : before;
    return <>{prefix}<mark>{hit[0]}</mark>{text.slice(hit.index + hit[0].length)}</>;
  };

  return (
    <div className="page saved-page">
      <TopBar title="Saved messages" backTo={thread ? `/t/${encodeURIComponent(thread)}` : "/"}
        subtitle={thread ? title || "This thread" : "All threads · Newest saves first"}
        right={thread && <Link href="/saved" className="btn small">Show all</Link>}
        below={
          <div className="saved-search">
            <div className="search">
              <IconSearch aria-hidden />
              <input ref={search} type="search" dir="auto" value={query} maxLength={200}
                aria-keyshortcuts="Control+k Meta+k" aria-label="Search saved messages" placeholder="Search text, threads and files"
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => { if (e.key === "Escape" && !e.nativeEvent.isComposing) query ? clear() : e.currentTarget.blur(); }} />
              {query && <button type="button" aria-label="Clear search" onClick={clear}><IconClose aria-hidden /></button>}
            </div>
          </div>
        } />
      <main className="page-body" aria-label="Saved messages" aria-busy={loading}
        data-scroll-pending={loading && !result.messages.length ? "" : undefined}>
        {result.messages.length > 0 && (
          <ul className="saved-list">
            {result.messages.map(m => {
              const from = m.sender === "user" ? "You" : m.agent || "Agent";
              const href = messagePath(m.thread_id, m.id) + "&from=saved";
              const label = m.title || m.agent || "Untitled thread";
              const file = m.filenames.find(name => match?.test(name)) ?? m.filenames[0];
              return (
                <li key={m.id} data-scroll-anchor={`/saved#${m.id}`}>
                  <Link className="saved-entry" href={href}>
                    <Avatar name={from} />
                    <span className="saved-content">
                      <span className="saved-heading">
                        <strong dir="auto" title={label}>{highlight(label, true)}</strong>
                      </span>
                      <span className="saved-from">
                        <bdi title={`Sent ${fullDateTime(m.created_at)}`}>{highlight(from, true)}</bdi>
                        {m.sender === "user" && match?.test(m.agent) && <> · <bdi>{highlight(m.agent, true)}</bdi></>}
                        {" · "}<time dateTime={m.saved_at} title={fullDateTime(m.saved_at)}>Saved {relativeTime(m.saved_at, now)}</time>
                      </span>
                      {m.preview && <span className="saved-preview" dir="auto">{highlight(m.preview)}</span>}
                      {file && <span className="saved-files" title={m.filenames.join(", ")}>
                        <IconAttach aria-hidden /><bdi>{highlight(file, true)}</bdi>
                        {m.filenames.length > 1 && <span>+{m.filenames.length - 1}</span>}
                      </span>}
                    </span>
                  </Link>
                  <BookmarkButton id={m.id} saved />
                </li>
              );
            })}
          </ul>
        )}
        {loading && <div className="saved-status" role="status">Loading saved messages…</div>}
        {error && <p role="alert" className="saved-status">Couldn’t load saved messages.</p>}
        {!loading && (error || result.next_cursor) &&
          <button className="btn block" type="button" onClick={() => load.current()}>{error ? "Retry" : "Load more"}</button>}
        {!loading && !error && !result.messages.length && !result.next_cursor && (
          <div className="empty" role="status">
            <div className="glyph"><IconBookmark aria-hidden /></div>
            <h2>{term ? "No matching messages" : thread ? "Nothing saved in this thread" : "Keep a message handy"}</h2>
            {term ? <button type="button" className="btn" onClick={clear}>Clear search</button> :
              <p>Tap the bookmark below a message to find it here later, even if you archive the thread.</p>}
          </div>
        )}
      </main>
    </div>
  );
}
