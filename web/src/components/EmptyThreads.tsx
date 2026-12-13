import type { InboxView } from "../lib/inbox";
import { Link } from "./Common";
import { IconInbox, IconPlus, IconTerminal } from "./Icons";
import "./empty-threads.css";

type Props = {
  view: InboxView;
  searching: boolean;
  otherMatches: boolean;
  onView: (view: InboxView) => void;
  activeCount: number;
  start?: string;
};

const copy = {
  search: ["No matching threads", "Search all messages to look inside conversations and filenames, including archived threads."],
  filtered: ["No matches in this filter", "Choose All to see matching threads outside this filter."],
  archived: ["Your archive is empty", "Use the menu on a thread to archive it. You can still find it in search."],
  unread: ["You’re all caught up", "No unread messages or pending questions."],
  working: ["No activity right now", "Live progress appears here while your agents are working."],
  live: ["No active sessions", "Connected sessions appear here, even while they wait for your next message."],
  all: ["No threads yet", "Your conversations will appear here when an agent sends a message."],
};

export function EmptyThreads({ view, searching, otherMatches, onView, activeCount, start }: Props) {
  const kind = searching ? (otherMatches ? "filtered" : "search") : view;
  const [title, body] = copy[kind];
  return (
    <div className="empty empty-threads">
      <EmptyArt kind={kind} />
      <h2>{title}</h2>
      <p>{body}</p>
      {!searching && (view === "working" && activeCount > 0 ? (
        <button type="button" className="btn" onClick={() => onView("live")}><IconTerminal aria-hidden />View active sessions</button>
      ) : start && (view === "working" || view === "live") ? (
        <Link className="btn primary" href={start}><IconPlus aria-hidden />New session</Link>
      ) : view !== "all" && (
        <button type="button" className="btn" onClick={() => onView("all")}><IconInbox aria-hidden />View all threads</button>
      ))}
    </div>
  );
}

// Small, theme-aware spot illustrations. Keep text and actions outside
// the artwork so they reflow at larger text sizes.
function EmptyArt({ kind }: { kind: keyof typeof copy }) {
  const ink = "var(--accent)";
  const paper = "var(--surface)";
  const line = "var(--accent-text)";
  const gold = "#ffba43";
  return (
    <svg className="empty-art" viewBox="0 0 152 110" fill="none" aria-hidden strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="76" cy="96" rx="45" ry="5" fill="var(--accent-soft)" />
      <path d="M19 34h9m-4.5-4.5v9m95 41h8m-4-4v8" stroke={ink} strokeWidth="2.5" />
      <path d="m116 18 2.7 6.3L125 27l-6.3 2.7L116 36l-2.7-6.3L107 27l6.3-2.7Z" fill={gold} />
      <circle cx="24" cy="72" r="3" fill={gold} />
      {kind === "unread" ? <>
        <path d="M36 52 69 25q6-5 12 0l33 27v30q0 7-7 7H43q-7 0-7-7Z" fill="var(--accent-strong)" />
        <g transform="rotate(-7 73 46)">
          <rect x="49" y="18" width="50" height="55" rx="7" fill={paper} stroke={ink} strokeWidth="2.5" />
          <path d="M62 35h24M62 45h15" stroke={ink} strokeWidth="3" opacity=".65" />
        </g>
        <path d="m36 52 33 18q6 3 12 0l33-18v30q0 7-7 7H43q-7 0-7-7Z" fill={ink} />
        <path d="m40 85 22-15m47 15L87 70" stroke={line} strokeWidth="2.5" opacity=".5" />
        <circle cx="100" cy="53" r="17" fill="#15864a" stroke="var(--bg)" strokeWidth="3" />
        <path d="m92 53 5 5 11-11" stroke="white" strokeWidth="4" />
      </> : kind === "archived" ? <>
        <path d="M40 29q0-6 6-6h15l8 8h30q6 0 6 6v26H40Z" fill={gold} transform="rotate(-9 73 43)" />
        <rect x="51" y="30" width="53" height="39" rx="5" fill={paper} stroke={ink} strokeWidth="2.5" transform="rotate(9 78 49)" />
        <path d="m62 39 22 4" stroke={ink} strokeWidth="3" opacity=".65" />
        <rect x="39" y="52" width="74" height="38" rx="7" fill={ink} />
        <rect x="33" y="47" width="86" height="13" rx="4" fill="var(--accent-strong)" stroke="var(--bg)" strokeWidth="2.5" />
        <rect x="62" y="67" width="28" height="12" rx="3" fill={line} />
        <path d="M70 73h12" stroke={ink} strokeWidth="2.5" />
      </> : kind === "search" || kind === "filtered" ? <>
        <g transform="rotate(-7 64 51)">
          <rect x="38" y="19" width="60" height="63" rx="9" fill={paper} stroke={ink} strokeWidth="3" />
          <path d="M52 36h31M52 47h18M52 58h13" stroke={ink} strokeWidth="4" opacity=".6" />
        </g>
        <path d="m99 72 16 16" stroke={ink} strokeWidth="10" />
        <circle cx="88" cy="60" r="21" fill={paper} stroke="var(--bg)" strokeWidth="10" />
        <circle cx="88" cy="60" r="21" fill="var(--accent-soft)" stroke={ink} strokeWidth="6" />
        <path d="M77 58q2-8 10-9" stroke={ink} strokeWidth="3.5" opacity=".6" />
      </> : <>
        <rect x="39" y="30" width="76" height="53" rx="9" fill="var(--accent-soft)" stroke={ink} strokeWidth="2.5" transform="rotate(8 77 56)" />
        <rect x="32" y="33" width="78" height="53" rx="9" fill={ink} stroke="var(--bg)" strokeWidth="3" />
        <path d="M44 44h1m6 0h1m6 0h1" stroke={line} strokeWidth="3" opacity=".8" />
        {kind === "working" ? <>
          <path d="M49 61q5 7 11 0m20 0q5 7 11 0M66 71q4 3 8 0" stroke={line} strokeWidth="3" />
          <path d="M69 18h8l-8 8h8m6-19h12L83 19h12" stroke={ink} strokeWidth="3" />
        </> : <>
          <path d="m48 55 9 8-9 8m18 0h12" stroke={line} strokeWidth="4" />
          <g transform="rotate(28 101 64)">
            <path d="M95 48v12m12-12v12" stroke={gold} strokeWidth="4" />
            <path d="M88 59h26v7a13 13 0 0 1-26 0Z" fill={gold} stroke="var(--bg)" strokeWidth="3" />
            <path d="M101 79v8q0 6 7 6" stroke={gold} strokeWidth="4" />
          </g>
        </>}
      </>}
    </svg>
  );
}
