import { loadInbox, useStore } from "../lib/store";
import { IconRefresh } from "./Icons";
import "./inbox-loading.css";

export function InboxLoading({ label }: { label: string }) {
  return (
    <div className="thread-list grouped inbox-loading" role="status" aria-label={label}>
      {[0, 1, 2].map(i => (
        <div key={i} className="loading-thread" aria-hidden>
          <span className="skeleton" />
          <span className="skeleton" />
          <span className="skeleton" />
          <span className="skeleton" />
        </div>
      ))}
    </div>
  );
}

function WaitingInbox() {
  return (
    <svg viewBox="0 0 124 92" width="124" height="92" aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="62" cy="82" rx="47" ry="5" fill="var(--accent-soft)" />
      <path d="M24 62 35 37Q36 34 41 34H83Q88 34 89 37L100 62Z" fill="var(--accent-strong)" />
      <g transform="rotate(-9 60 40)">
        <rect x="35" y="11" width="50" height="57" rx="6" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2.5" />
        <path d="M46 24H61M46 34H74M46 43H68" stroke="var(--accent)" opacity=".55" strokeWidth="4" />
      </g>
      <path d="M24 58H47Q51 58 53 63T62 68 71 63 77 58H100V73Q100 81 92 81H32Q24 81 24 73Z" fill="var(--accent)" />
      <circle cx="88" cy="24" r="14" fill="var(--amber)" stroke="var(--surface)" strokeWidth="3" />
      <path d="M88 18V25M88 30V30.3" stroke="#402900" strokeWidth="3" />
      <path d="M14 40H23M18.5 35.5V44.5M106 46H112M109 43V49" stroke="var(--accent)" strokeWidth="2.5" />
    </svg>
  );
}

export function InboxRecovery() {
  const retrying = useStore(s => s.inboxRetrying);
  const offline = useStore(s => s.inboxProblem === "offline");
  return (
    <div className="inbox-recovery">
      <WaitingInbox />
      <div role="status">
        <h2>Couldn’t load your inbox</h2>
        <p>{offline ? "Check your connection and try again." : "The server is temporarily unavailable."}</p>
      </div>
      <button type="button" className="btn primary" disabled={retrying} onClick={() => void loadInbox()}>
        <IconRefresh aria-hidden />{retrying ? "Retrying…" : "Try again"}
      </button>
    </div>
  );
}
