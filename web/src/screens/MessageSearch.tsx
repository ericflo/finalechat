import { useResultReader } from "../components/ResultReader";
import { useRef, useState } from "react";
import { useSearchShortcut } from "../lib/useSearchShortcut";
import { IconClose, IconSearch } from "../components/Icons";
import { MessageFilterBar, MessageResults } from "../components/MessageResults";
import { TopBar } from "../components/TopBar";
import { useMessageSearch } from "../lib/useMessageSearch";
import { historyEntryKey } from "../lib/router";
import { rememberSearch, searchPosition } from "../lib/searchMemory";
import { fullDateTime } from "../lib/time";
import { useStore } from "../lib/store";

export function MessageSearchScreen({ thread }: { thread: string | null }) {
  const title = useStore(s => thread ? s.threads[thread]?.title : "");
  const [key] = useState(historyEntryKey);
  const [term, setTerm] = useState(() => searchPosition(key).query);
  const [filters, setFilters] = useState(() => searchPosition(key).filters);
  const [input, setInput] = useState(term);
  const [attempt, setAttempt] = useState(0);
  const { result, busy, error, loadMore, stop } = useMessageSearch(term, filters, { key, attempt, thread: thread ?? undefined });
  const field = useRef<HTMLInputElement>(null);
  const count = result.messages.length;
  const reader = useResultReader(result.messages);

  useSearchShortcut(field);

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
    <div className="page saved-page" data-scoped={!!thread || undefined}>
      <TopBar right={reader.button} title={thread ? "Search this thread" : "Search messages"}
        subtitle={thread ? title || result.messages[0]?.title || "Messages and filenames" : "All threads, including archived"}
        backTo={thread ? `/t/${encodeURIComponent(thread)}` : "/"} below={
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
            <MessageResults reader={reader} messages={result.messages} term={term} showFiles={filters.with_files} singleThread={!!thread} />
          </>}
          {busy && (thread && result.next ? (
            <div className="search-progress">
              <span className="spinner" aria-hidden />
              <span role="status">{result.through
                ? <>Searching before <time dateTime={result.through}>{fullDateTime(result.through)}</time></>
                : "Searching older messages…"}</span>
              <button className="btn small" type="button" aria-label="Stop searching" onClick={stop}>Stop</button>
            </div>
          ) : <p className="saved-status" role="status">Searching messages…</p>)}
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
            <button className="btn block" type="button" onClick={loadMore}>{error ? "Retry" : "Search older messages"}</button>
          )}
        </>}
      </main>
    </div>
  );
}
