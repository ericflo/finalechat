import type { MouseEvent } from "react";
import { replySource } from "../lib/inbox";
import { compactTime, fullDateTime } from "../lib/time";
import type { useMessageSearch } from "../lib/useMessageSearch";
import { Link } from "./Common";
import { FileName } from "./FileName";
import { highlightMatch } from "./highlightMatch";
import { IconAttach } from "./Icons";
import { locateMessage, messagePath } from "./LinkedMessage";
import "./sidebar-messages.css";

type Props = {
  search: ReturnType<typeof useMessageSearch>;
  pattern: RegExp | null;
  now: number;
  files: boolean;
  onPick?: () => void;
};

export function SidebarMessages({ search, pattern, now, files, onPick }: Props) {
  const { result, error, busy, loadMore } = search;
  const active = new URLSearchParams(location.search).get("m");
  const rows = result.messages.map(m => {
    const from = m.sender === "user" ? replySource(m.origin) : m.sender === "system" ? "System" : m.agent || "Agent";
    const title = m.title || m.agent || "Untitled thread";
    const filenameHit = m.filenames.find(name => pattern?.test(name));
    const file = filenameHit ?? (files || !m.preview ? m.filenames[0] : undefined);
    const fileOnly = filenameHit && !pattern?.test(m.preview);
    const selected = active === m.id;
    // A second click on the selected result should still return to the
    // passage after scrolling, without creating a duplicate history entry.
    const revisit = (e: MouseEvent) => {
      if (e.button || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const node = document.getElementById(`message-${m.id}`);
      if (!node) return;
      e.preventDefault();
      requestAnimationFrame(() => { if (node.isConnected) locateMessage(node); });
    };
    return (
      <Link key={m.id} className="sidebar-row sidebar-message" href={messagePath(m.thread_id, m.id)}
        aria-current={selected ? "location" : undefined} onClickCapture={selected ? revisit : undefined} onClick={onPick}>
        <span className="sidebar-line">
          <strong dir="auto" title={title}>{title}</strong>
          <time dateTime={m.created_at} title={fullDateTime(m.created_at)}>{compactTime(m.created_at, now)}</time>
        </span>
        {file && <span className="sidebar-file" title={file}>
          <IconAttach aria-hidden /><FileName name={file} match={pattern} compact />
        </span>}
        <span className={fileOnly ? "sidebar-detail" : "sidebar-detail sidebar-match"}>
          <b><bdi>{from}</bdi></b>{m.preview && <> · <bdi>{highlightMatch(m.preview, pattern, { before: 16 })}</bdi></>}
        </span>
      </Link>
    );
  });
  return (
    <>
      {rows}
      <div className="older-matches">
        {busy ? <p role="status">Searching messages…</p>
          : error ? <p role="alert">Couldn’t search messages.</p>
          : !rows.length && <p role="status">{result.next ? "No matches so far" : "No matching messages"}</p>}
        {!busy && !error && result.through && <p>Searched back to {fullDateTime(result.through)}</p>}
        {!busy && (error || result.next) && (
          <button type="button" onClick={loadMore}>{error ? "Retry" : "Search older messages"}</button>
        )}
      </div>
    </>
  );
}
