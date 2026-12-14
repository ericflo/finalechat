import { useId, type KeyboardEvent, type MouseEvent } from "react";
import { replySource } from "../lib/inbox";
import { useSearchPattern } from "../lib/useSearchPattern";
import { compactTime, dayLabel, fullDateTime, sameDay, shortTime, useNow } from "../lib/time";
import type { MessageFilters, MessageHit, SavedMessage } from "../lib/types";
import { BookmarkButton } from "./BookmarkButton";
import { Link } from "./Common";
import { FileName } from "./FileName";
import { IconAttach } from "./Icons";
import { highlightMatch } from "./highlightMatch";
import { messagePath } from "./LinkedMessage";
import { ResultFiles } from "./ResultFiles";
import { ResultReader, type Reader } from "./ResultReader";
import "./message-results.css";

const senders = [
  [undefined, "All", "All senders"],
  ["me", "You", "Replies sent in FinaleChat"],
  ["terminal", "Terminal", "Prompts mirrored from a terminal"],
  ["agent", "Agents", "Messages from agents"],
] as const;

export function MessageFilterBar({ filters, onChange }: { filters: MessageFilters; onChange: (next: MessageFilters) => void }) {
  const group = useId();
  return (
    <div className="message-filters">
      <div className="message-senders" role="radiogroup" aria-label="Sender">
        {senders.map(([from, label, title]) => (
          <label key={label} title={title}>
            <input type="radio" name={group} checked={filters.from === from} aria-description={title}
              onChange={() => onChange({ ...filters, from })} />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <button type="button" aria-pressed={!!filters.with_files} aria-label="With files" title="Only messages with attachments"
        onClick={() => onChange({ ...filters, with_files: !filters.with_files })}>
        <IconAttach aria-hidden /><span>With files</span>
      </button>
    </div>
  );
}

// Saves are ordered by the bookmark, even for messages sent years ago.
function resultDate(message: SavedMessage | MessageHit) {
  return "saved_at" in message ? message.saved_at : message.created_at;
}

export function MessageResults({ messages, term, reader, showFiles = false, singleThread = false }: {
  messages: SavedMessage[] | MessageHit[]; term: string; reader: Reader; showFiles?: boolean; singleThread?: boolean;
}) {
  const now = useNow(60000);
  const match = useSearchPattern(term);
  const highlight = (text: string, compact = false) => highlightMatch(text, match,
    compact ? { before: 10 } : { narrow: 18, before: 36, wide: 84 });

  const list = (
    <ul ref={reader.list} className={singleThread ? "saved-list thread-results" : "saved-list"}>
      {messages.map((m, index) => {
        const from = m.sender === "user" ? replySource(m.origin) : m.sender === "system" ? "System" : m.agent || "Agent";
        const savedList = "saved_at" in m;
        const source = savedList ? "saved" : "search";
        const href = messagePath(m.thread_id, m.id) + "&from=" + source;
        const date = resultDate(m);
        const timestamp = savedList ? `Saved ${fullDateTime(date)} · Sent ${fullDateTime(m.created_at)}` : fullDateTime(date);
        const label = m.title || m.agent || "Untitled thread";
        const file = m.filenames.find(name => match?.test(name)) ?? m.filenames[0];
        const attachments = showFiles && m.attachments?.length ? m.attachments : null;
        return (
          <li key={m.id} data-scroll-anchor={`/${source}#${m.id}`}>
            {singleThread && (!index || !sameDay(date, resultDate(messages[index - 1]!))) && (
              <div className="result-day">{savedList && "Saved · "}{dayLabel(date)}</div>
            )}
            <Link className="saved-entry" data-search-result="" href={href} passage={term}
              aria-keyshortcuts="Space" aria-description="Space reads this message here. Enter opens the thread."
              aria-current={reader.current?.id === m.id ? "true" : undefined}
              onKeyDown={(e: KeyboardEvent) => {
                if (e.altKey || e.metaKey || e.shiftKey || e.ctrlKey || e.nativeEvent.isComposing) return;
                if (e.key === "Escape" && reader.split) reader.close();
                else if (e.key === " ") {
                  if (!e.repeat) {
                    if (reader.current?.id === m.id) reader.close();
                    else reader.select(m.id);
                  }
                } else return;
                e.preventDefault();
              }}
              onFocus={() => { if (reader.split) reader.select(m.id); }}
              onClickCapture={(e: MouseEvent) => {
                if (!reader.split || !e.detail || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                e.stopPropagation();
                e.preventDefault();
                reader.select(m.id);
              }}>
              {singleThread ? (
                <span className="result-byline" data-sender={m.sender}>
                  <bdi title={from}>{savedList ? highlight(from, true) : from}</bdi>
                  <time dateTime={date} title={timestamp} aria-label={timestamp}>{shortTime(date)}</time>
                </span>
              ) : (
                <span className="saved-heading">
                  <strong dir="auto" title={label}>{highlight(label, true)}</strong>
                  <span className="saved-from" data-sender={m.sender}>
                    <span className="saved-author" title={from}>
                      <bdi>{highlight(from, true)}</bdi>
                      {m.sender === "user" && match?.test(m.agent) && <> · <bdi>{highlight(m.agent, true)}</bdi></>}
                    </span>
                    <time dateTime={date} title={timestamp} aria-label={timestamp}>{compactTime(date, now)}</time>
                  </span>
                </span>
              )}
              <span className="saved-content">
                {m.preview && <span className="saved-preview" dir="auto">{highlight(m.preview)}</span>}
                {!attachments && file && (showFiles ? m.filenames : [file]).map((name, index) => (
                  <span key={index} className={showFiles ? "saved-files full" : "saved-files"}
                    title={showFiles ? name : m.filenames.join(", ")}>
                    <IconAttach aria-hidden /><FileName name={name} match={match} compact={!showFiles} />
                    {!showFiles && m.filenames.length > 1 && <span>+{m.filenames.length - 1}</span>}
                  </span>
                ))}
              </span>
            </Link>
            <BookmarkButton id={m.id} saved={savedList || m.saved} />
            {attachments && <ResultFiles files={attachments} match={match} />}
          </li>
        );
      })}
    </ul>
  );
  return (
    <div className={reader.split ? "result-split" : undefined}>
      {list}
      <ResultReader reader={reader} messages={messages} term={term} />
    </div>
  );
}
