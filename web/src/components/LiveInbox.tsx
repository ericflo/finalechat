import { useState } from "react";
import { sessionProject } from "../lib/inbox";
import type { Thread } from "../lib/types";
import { refreshLive, useStore } from "../lib/store";
import { fullDateTime, sameDay, shortTime } from "../lib/time";
import { IconAlert, IconBranch, IconFolder, IconRefresh, IconServer } from "./Icons";
import "./live-inbox.css";

// The active session list and the older thread lookups can fail separately.
// A failed list refresh must not turn a previously good list into an empty one.
export function useLiveStatus(active: boolean) {
  return useStore(s => {
    if (!active) return "ready";
    if (s.liveProblem) return "unavailable";
    if (s.liveCheckedAt === null) return "loading";
    if (s.liveDetails === "error" && Object.keys(s.live).some(id => !s.threads[id])) return "partial";
    return s.liveDetails === "loading" ? "loading" : "ready";
  });
}

function WaitingTerminal() {
  return (
    <svg viewBox="0 0 128 94" width="128" height="94" aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="64" cy="84" rx="46" ry="5" fill="var(--accent-soft)" />
      <path d="M10 54h9m-4.5-4.5v9M98 11h7m-3.5-3.5v7" stroke="var(--accent-strong)" strokeWidth="2.5" />
      <rect x="30" y="12" width="72" height="53" rx="9" transform="rotate(-8 66 38)" fill="var(--accent-soft)" stroke="var(--accent)" strokeWidth="2" />
      <rect x="25" y="23" width="76" height="55" rx="9" fill="var(--accent)" stroke="var(--surface)" strokeWidth="3" />
      <path d="M37 33h1m6 0h1m6 0h1" stroke="var(--surface)" opacity=".7" strokeWidth="3.5" />
      <path d="m41 47 9 8-9 8m18 0h13" stroke="var(--surface)" strokeWidth="4" />
      <circle cx="96" cy="61" r="16" fill="var(--amber)" stroke="var(--surface)" strokeWidth="3" />
      <path d="M96 54v8m0 6v.1" stroke="#44280a" strokeWidth="3" />
    </svg>
  );
}

export function LiveProblem({ partial, hasRows }: { partial: boolean; hasRows: boolean }) {
  const checked = useStore(s => s.liveCheckedAt);
  const [retrying, setRetrying] = useState(false);
  const iso = checked && new Date(checked).toISOString();
  const last = iso && (sameDay(iso, new Date().toISOString()) ? shortTime(iso) : fullDateTime(iso));
  const title = partial ? "Some sessions couldn’t load" : "Couldn’t check active sessions";
  const detail = partial ? "Retry to find the remaining conversations." : last ? `Last checked at ${last}.` : "Check your connection and try again.";
  const compact = partial || hasRows;
  return (
    <div className={compact ? "live-problem" : "inbox-recovery"}>
      {compact ? <IconAlert aria-hidden /> : <WaitingTerminal />}
      <div role="status">
        <h2>{title}</h2>
        <p>{detail}</p>
      </div>
      <button type="button" className={compact ? "btn small" : "btn primary"} disabled={retrying}
        onClick={() => {
          setRetrying(true);
          void refreshLive().finally(() => setRetrying(false));
        }}>
        <IconRefresh aria-hidden />{retrying ? "Checking…" : "Try again"}
      </button>
    </div>
  );
}

export function SessionLocation({ thread }: { thread: Thread }) {
  const project = sessionProject(thread);
  const host = thread.meta?.host ?? thread.meta?.hostname;
  const branch = thread.meta?.branch;
  const fields = [
    { label: "Project", Icon: IconFolder, value: project?.name, title: project?.path },
    { label: "Branch", Icon: IconBranch, value: branch },
    { label: "Host", Icon: IconServer, value: host },
  ].filter(field => typeof field.value === "string" && field.value.trim());
  if (!fields.length) return null;
  return (
    <div className="session-location">
      {fields.map(({ label, Icon, value, title }) => (
        <span key={label} title={`${label} · ${title || value}`}>
          <Icon role="img" aria-label={label} /><bdi>{String(value)}</bdi>
        </span>
      ))}
    </div>
  );
}
