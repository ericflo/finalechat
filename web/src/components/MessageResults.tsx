import { useMemo } from "react";
import { fullDateTime, relativeTime, useNow } from "../lib/time";
import type { MessageHit, SavedMessage } from "../lib/types";
import { BookmarkButton } from "./BookmarkButton";
import { Avatar, Link } from "./Common";
import { IconAttach } from "./Icons";
import { messagePath } from "./LinkedMessage";
import "./message-results.css";

export function MessageResults({ messages, term }: { messages: SavedMessage[] | MessageHit[]; term: string }) {
  const now = useNow(60000);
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
    <ul className="saved-list">
      {messages.map(m => {
        const from = m.sender === "user" ? "You" : m.agent || "Agent";
        const savedList = "saved_at" in m;
        const source = savedList ? "saved" : "search";
        const href = messagePath(m.thread_id, m.id) + "&from=" + source;
        const date = savedList ? m.saved_at : m.created_at;
        const label = m.title || m.agent || "Untitled thread";
        const file = m.filenames.find(name => match?.test(name)) ?? m.filenames[0];
        return (
          <li key={m.id} data-scroll-anchor={`/${source}#${m.id}`}>
            <Link className="saved-entry" href={href}>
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
                {file && <span className="saved-files" title={m.filenames.join(", ")}>
                  <IconAttach aria-hidden /><bdi>{highlight(file, true)}</bdi>
                  {m.filenames.length > 1 && <span>+{m.filenames.length - 1}</span>}
                </span>}
              </span>
            </Link>
            <BookmarkButton id={m.id} saved={savedList || m.saved} />
          </li>
        );
      })}
    </ul>
  );
}
