import { useId } from "react";
import { replySource } from "../lib/inbox";
import { useSearchPattern } from "../lib/useSearchPattern";
import { fullDateTime, relativeTime, useNow } from "../lib/time";
import type { MessageFilters, MessageHit, SavedMessage } from "../lib/types";
import { BookmarkButton } from "./BookmarkButton";
import { Avatar, Link } from "./Common";
import { FileName } from "./FileName";
import { IconAttach } from "./Icons";
import { highlightMatch } from "./highlightMatch";
import { messagePath } from "./LinkedMessage";
import { ResultFiles } from "./ResultFiles";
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

export function MessageResults({ messages, term, showFiles = false }: {
  messages: SavedMessage[] | MessageHit[]; term: string; showFiles?: boolean;
}) {
  const now = useNow(60000);
  const match = useSearchPattern(term);
  const highlight = (text: string, compact = false) => highlightMatch(text, match, compact ? { before: 10 } : undefined);

  return (
    <ul className="saved-list">
      {messages.map(m => {
        const from = m.sender === "user" ? replySource(m.origin) : m.sender === "system" ? "System" : m.agent || "Agent";
        const savedList = "saved_at" in m;
        const source = savedList ? "saved" : "search";
        const href = messagePath(m.thread_id, m.id) + "&from=" + source;
        const date = savedList ? m.saved_at : m.created_at;
        const label = m.title || m.agent || "Untitled thread";
        const file = m.filenames.find(name => match?.test(name)) ?? m.filenames[0];
        const attachments = showFiles && m.attachments?.length ? m.attachments : null;
        return (
          <li key={m.id} data-scroll-anchor={`/${source}#${m.id}`}>
            <Link className="saved-entry" data-search-result="" href={href} passage={term}>
              <Avatar name={from} />
              <span className="saved-content">
                <span className="saved-heading">
                  <strong dir="auto" title={label}>{highlight(label, true)}</strong>
                </span>
                <span className="saved-from">
                  <bdi title={`Sent ${fullDateTime(m.created_at)}`}>{highlight(from, true)}</bdi>
                  {m.sender === "user" && match?.test(m.agent) && <> · <bdi>{highlight(m.agent, true)}</bdi></>}
                  {" · "}<time dateTime={date} title={fullDateTime(date)}>{savedList && "Saved "}{relativeTime(date, now)}</time>
                </span>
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
}
