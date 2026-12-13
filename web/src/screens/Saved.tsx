import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BookmarkButton } from "../components/BookmarkButton";
import { Avatar, Link } from "../components/Common";
import { IconAttach, IconBookmark, IconClose, IconSearch } from "../components/Icons";
import { messagePath } from "../components/LinkedMessage";
import { TopBar } from "../components/TopBar";
import { api } from "../lib/api";
import { historyEntryKey } from "../lib/router";
import { onBookmarkChange, onMessageRemoved, onThreadRemoved, useStore } from "../lib/store";
import { compactTime, dayLabel, fullDateTime, useNow } from "../lib/time";
import type { SavedMessage } from "../lib/types";
import "./saved.css";

// Restore the last search on Back, without putting any private text in a
// URL, browser history or persistent storage.
let lastSearch: { user: string; key: string; query: string } | undefined;
type Results = { term: string; thread: string | null; messages: SavedMessage[]; next_cursor?: string };
const empty: Results = { term: "", thread: null, messages: [] };

export function SavedScreen({ thread }: { thread: string | null }) {
  const user = useStore(s => s.user && s.user.id);
  const title = useStore(s => thread ? s.threads[thread]?.title : "");
  const [query, setQuery] = useState(() =>
    lastSearch?.key === historyEntryKey() && lastSearch.user === user ? lastSearch.query : "");
  const search = useRef<HTMLInputElement>(null);
  const term = query.trim();
  const [page, setPage] = useState<Results>(empty);
  const result = page.term === term && page.thread === thread ? page : empty;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const load = useRef<(cursor?: string) => void>(() => {});
  const now = useNow(60000);

  useEffect(() => {
    lastSearch = user && term ? { user, key: historyEntryKey(), query } : undefined;
  }, [query, term, user, thread]);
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
      else setRevision(value => value + 1);
    });

    setPage(empty);
    setError(false);
    setLoading(true);
    load.current = async cursor => {
      setLoading(true);
      setError(false);
      try {
        const response = await api.savedMessages(thread, term, cursor, signal);
        if (signal.aborted) return;
        setPage(old => {
          const previous = cursor ? old.messages : [];
          const seen = new Set(previous.map(m => m.id));
          return {
            term, thread,
            messages: [...previous, ...response.messages.filter(m => visible(m) && !seen.has(m.id))],
            next_cursor: response.next_cursor,
          };
        });
      } catch {
        if (!signal.aborted) setError(true);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    };
    const timer = window.setTimeout(() => load.current(), term ? 200 : 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      offBookmark();
      offThread();
      offMessage();
    };
  }, [term, thread, user, revision]);

  const clear = () => {
    setQuery("");
    search.current?.focus();
  };
  const match = useMemo(() => term ? new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu") : null, [term]);
  const highlight = (text: string) => {
    const hit = match?.exec(text);
    if (!hit) return text;
    return <>{text.slice(0, hit.index)}<mark>{hit[0]}</mark>{text.slice(hit.index + hit[0].length)}</>;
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
      <main className="page-body" aria-label="Saved messages" aria-busy={loading}>
        {result.messages.length > 0 && (
          <ul className="saved-list">
            {result.messages.map(m => {
              const from = m.sender === "user" ? "You" : m.agent || "Agent";
              const href = messagePath(m.thread_id, m.id) + "&from=saved";
              return (
                <li key={m.id} data-scroll-anchor={href}>
                  <Link className="saved-entry" href={href}>
                    <Avatar name={from} />
                    <span className="saved-content">
                      <span className="saved-heading">
                        <strong dir="auto">{highlight(m.title || m.agent || "Untitled thread")}</strong>
                        <time title={`Saved ${fullDateTime(m.saved_at)}`} dateTime={m.saved_at}>{compactTime(m.saved_at, now)}</time>
                      </span>
                      <span className="saved-from">{highlight(from)} · <time dateTime={m.created_at} title={fullDateTime(m.created_at)}>{dayLabel(m.created_at)}</time></span>
                      {m.preview && <span className="saved-preview" dir="auto">{highlight(m.preview)}</span>}
                      {m.filenames.length > 0 && <span className="saved-files">
                        <IconAttach aria-hidden /><bdi>{highlight(m.filenames.join(", "))}</bdi>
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
          <button className="btn block" type="button" onClick={() => load.current(result.next_cursor)}>{error ? "Retry" : "Load more"}</button>}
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
