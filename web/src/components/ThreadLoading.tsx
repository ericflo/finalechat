import { useEffect, useState } from "react";
import { IconRefresh } from "./Icons";
import "./thread-loading.css";

export function ThreadLoading() {
  return (
    <div className="thread-loading" role="status" aria-label="Loading messages">
      {[2, 1, 3, 2].map((lines, i) => (
        <div className="loading-message" key={i} aria-hidden>
          {Array.from({ length: lines }, (_, line) => <span key={line} className="skeleton" />)}
        </div>
      ))}
    </div>
  );
}

export function ThreadRecovery({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div className="empty thread-recovery">
      <svg viewBox="0 0 120 94" width="120" height="94" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <ellipse cx="59" cy="84" rx="45" ry="5" fill="var(--accent-soft)" />
        <path d="M43 23H89Q100 23 100 34V72L87 64H43Q33 64 33 53V34Q33 23 43 23Z" fill="var(--accent)" />
        <g transform="rotate(-6 54 35)">
          <path d="M28 11H76Q87 11 87 22V44Q87 55 76 55H38L18 68V22Q18 11 28 11Z"
            fill="var(--surface)" stroke="var(--accent-strong)" strokeWidth="2.5" />
          <path d="M33 27H71M33 38H58" stroke="var(--accent)" strokeWidth="4" opacity=".6" />
        </g>
        <circle cx="87" cy="55" r="15" fill="var(--amber)" stroke="var(--surface)" strokeWidth="3" />
        <path d="M87 48V56M87 61V61.2" stroke="#402900" strokeWidth="3" />
      </svg>
      <div role="status">
        <h2>Couldn’t load messages</h2>
        <p>{error}</p>
      </div>
      <button type="button" className="btn primary" onClick={retry}><IconRefresh aria-hidden />Try again</button>
    </div>
  );
}

// The transcript is already readable. Wait out quick checks without
// shifting the header. Once shown, keep the same height through retries.
export function ThreadRefresh({ failed, retry }: { failed: boolean; retry: () => void }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (failed) { setVisible(true); return; }
    if (visible) return;
    const timer = window.setTimeout(() => setVisible(true), 450);
    return () => window.clearTimeout(timer);
  }, [failed, visible]);
  if (!visible) return null;
  if (failed) return (
    <button type="button" className="status-strip thread-refresh" onClick={retry} aria-label="Retry loading messages">
      Couldn’t refresh messages<span><IconRefresh aria-hidden />Retry</span>
    </button>
  );
  return (
    <div className="status-strip thread-refresh checking" role="status">
      <span className="spinner" aria-hidden />Checking for new messages…
    </div>
  );
}
