import { useLayoutEffect, useRef, useState } from "react";
import { useSearchShortcut } from "../lib/useSearchShortcut";
import { IconClose, IconSearch } from "../components/Icons";
import { MessageFilterBar, MessageResults } from "../components/MessageResults";
import { TopBar } from "../components/TopBar";
import { api } from "../lib/api";
import { historyEntryKey } from "../lib/router";
import { rememberSearch, searchPosition } from "../lib/searchMemory";
import { onBookmarkChange, onMessageRemoved, onThreadRemoved } from "../lib/store";
import { fullDateTime } from "../lib/time";
import type { MessageHit } from "../lib/types";

type Results = { messages: MessageHit[]; next?: string; through?: string };
const empty: Results = { messages: [] };

export function MessageSearchScreen() {
  const [key] = useState(historyEntryKey);
  const [term, setTerm] = useState(() => searchPosition(key).query);
  const [filters, setFilters] = useState(() => searchPosition(key).filters);
  const [input, setInput] = useState(term);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Results>(empty);
  const [busy, setBusy] = useState(!!term);
  const [error, setError] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const load = useRef<() => void>(() => {});
  const count = result.messages.length;

  useSearchShortcut(field);

  useLayoutEffect(() => {
    setResult(empty);
    setError(false);
    setBusy(!!term);
    if (!term) return;
    const controller = new AbortController();
    const { signal } = controller;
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
    const target = searchPosition(key).count;
    let pages = 0;
    let cursor: string | undefined;
    const read = async () => {
      setBusy(true);
      setError(false);
      try {
        do {
          const response = await api.searchMessages(term, filters, cursor, signal);
          if (signal.aborted) return;
          if (cursor && response.next_cursor === cursor) throw new Error("Repeated message search cursor");
          cursor = response.next_cursor;
          pages++;
          rememberSearch(key, term, pages, filters);
          setResult(old => {
            const seen = new Set(old.messages.map(m => m.id));
            const added = response.messages.filter(m => visible(m) && !seen.has(m.id))
              .map(m => ({ ...m, saved: bookmarks.get(m.id) ?? m.saved }));
            return { messages: [...old.messages, ...added], next: response.next_cursor, through: response.searched_through };
          });
        } while (cursor && pages < target);
      } catch {
        if (!signal.aborted) setError(true);
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    };
    load.current = read;
    const timer = window.setTimeout(read, 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      offMessage();
      offThread();
      offSave();
    };
  }, [key, term, filters, attempt]);

  const search = (text: string, nextFilters = filters) => {
    const next = text.trim();
    setInput(text);
    if (next === term && nextFilters === filters) setAttempt(value => value + 1);
    rememberSearch(key, next, 0, nextFilters);
    setTerm(next);
    setFilters(nextFilters);
    window.scrollTo(0, 0);
  };
  const clear = () => {
    search("");
    field.current?.focus();
  };

  return (
    <div className="page saved-page">
      <TopBar title="Search messages" subtitle="All threads, including archived" backTo="/" below={
        <form className="saved-search" role="search" onSubmit={e => {
          e.preventDefault();
          search(input);
          field.current?.blur();
        }}>
          <div className="message-query">
            <div className="search">
              <IconSearch aria-hidden />
              <input type="search" ref={field} value={input} dir="auto" enterKeyHint="search"
                aria-label="Search messages and filenames" aria-keyshortcuts="Control+k Meta+k ArrowDown"
                aria-description="Down Arrow moves to the first result."
                placeholder="Message or filename" maxLength={200}
                onChange={e => e.target.value ? setInput(e.target.value) : search("")}
                onKeyDown={e => {
                  if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (input) clear();
                    else field.current?.blur();
                  }
                }} />
              {input && <button type="button" aria-label="Clear search" onClick={clear}><IconClose aria-hidden /></button>}
            </div>
            <button className="btn primary" type="submit" disabled={!input.trim() || (busy && input.trim() === term)}>Search</button>
          </div>
          <MessageFilterBar filters={filters} onChange={next => search(input, next)} />
        </form>
      } />
      <main className="page-body" aria-label="Message results" aria-busy={busy} data-scroll-pending={busy ? "" : undefined}>
        {!term ? (
          <div className="empty">
            <div className="glyph"><IconSearch aria-hidden /></div>
            <h2>Find a message or file</h2>
            <p>Enter a phrase, a line of code or part of a filename.</p>
          </div>
        ) : <>
          {count > 0 && <>
            <p className="message-count" role="status">
              {count} {count === 1 ? "match" : "matches"} for <bdi>“{term}”</bdi>
            </p>
            <MessageResults messages={result.messages} term={term} showFiles={filters.with_files} />
          </>}
          {busy && <p className="saved-status" role="status">Searching messages…</p>}
          {error && <p className="saved-status" role="alert">Couldn’t search messages. Try again.</p>}
          {!busy && !error && !count && (
            <div className="empty" role="status">
              <div className="glyph"><IconSearch aria-hidden /></div>
              <h2>{result.next ? "No matches so far" : "No matching messages"}</h2>
              <p>{result.next ? "There are older messages left to search." : "Try a shorter phrase or a filename."}</p>
              {(filters.from || filters.with_files) && <button type="button" className="btn" onClick={() => search(input, {})}>Clear filters</button>}
            </div>
          )}
          {!busy && !error && result.through &&
            <p className="search-depth" role="status">Searched back to <time dateTime={result.through}>{fullDateTime(result.through)}</time></p>}
          {!busy && (error || result.next) && (
            <button className="btn block" type="button" onClick={() => load.current()}>{error ? "Retry" : "Search older messages"}</button>
          )}
        </>}
      </main>
    </div>
  );
}
