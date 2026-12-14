// What the inbox shows for a thread and in what order. Pure functions over
// the thread objects the API returns, so the rules can be tested without a
// browser (web/tests/inbox.mjs).

import type { Activity, Thread, ThreadRelay } from "./types";

/** The one thing a row's marker says: amber, green, accent, or nothing. */
export type RowState = "needs-you" | "working" | "unread" | "idle";

export type InboxView = "all" | "unread" | "working" | "live" | "archived";

const inboxViews: readonly InboxView[] = ["all", "unread", "working", "live", "archived"];

export function parseInboxView(raw: string | null | undefined): InboxView {
  return raw && (inboxViews as readonly string[]).includes(raw) ? (raw as InboxView) : "all";
}

export function inboxViewPath(view: InboxView): string {
  return view === "all" ? "/" : `/?view=${view}`;
}

/** An agent is working when it says so and the status has not lapsed. An
 * agent waiting on the user is not working. */
export function isWorking(t: Thread, now: number): boolean {
  const a = t.activity;
  return !!a && a.kind !== "waiting" && new Date(a.expires_at).getTime() > now;
}

/** Whether the agent a thread relays to is stopped on something on its
 * screen (thread meta `relay.state` "blocked"): the session waits, but on
 * the user to look, unlike an agent that is only ready for a message. */
export function relayBlocked(t: Pick<Thread, "meta"> | undefined): boolean {
  const relay = t?.meta?.relay;
  return !!relay && typeof relay === "object" && !Array.isArray(relay) && (relay as Record<string, unknown>).state === "blocked";
}

/** Whether a thread waits on the user: a question is pending, or the agent
 * it relays to is stopped on its screen. The relay state counts only while
 * a session runs in the thread (`live`, by thread id) and its waiting status
 * is fresh, so a state left behind by a session that ended is not read. */
export function needsUser(t: Thread, now: number, live: Record<string, unknown> = {}): boolean {
  if (t.archived_at) return false;
  if (t.pending_questions > 0) return true;
  const a = t.activity;
  return !!live[t.id] && relayBlocked(t) && !!a && a.kind === "waiting" && new Date(a.expires_at).getTime() > now;
}

export function rowState(t: Thread, now: number, live: Record<string, unknown> = {}): RowState {
  if (t.archived_at) return "idle";
  if (needsUser(t, now, live)) return "needs-you";
  if (isWorking(t, now)) return "working";
  if (t.unread_count > 0) return "unread";
  return "idle";
}

/** The thread's summary: `description`, falling back to its `summary` alias. */
export function threadSummary(t: Thread): string {
  return (t.description || t.summary || "").trim();
}

// Keep the searchable fields in sync with ListThreads. Only top-level
// strings can match. Integration payloads like relay are intentionally opaque.
const sessionLabels = [
  ["project", "Project"], ["cwd", "Folder"], ["branch", "Branch"],
  ["host", "Host"], ["hostname", "Host"], ["model", "Model"],
] as const;

export function sessionMatch(t: Thread, pattern: RegExp) {
  for (const [key, label] of sessionLabels) {
    const value = t.meta?.[key];
    if (typeof value === "string" && pattern.test(value)) return { label, value };
  }
}

export function matchesThread(t: Thread, pattern: RegExp) {
  return [t.title, t.agent, threadSummary(t), t.preview, t.external_id].some(s => s && pattern.test(s)) ||
    !!sessionMatch(t, pattern);
}

// A connected session can be waiting for an external job or for a reply.
// Only a pending question or a fresh blocked status needs the reader.
export function sessionStatus(needsYou: boolean, activity: Activity | null, relay: ThreadRelay | null) {
  if (needsYou) return "Needs you";
  if (activity) return activity.kind === "waiting" ? "Waiting" : "Working";
  if (relay?.state === "idle") return "Idle";
  if (relay?.state === "starting") return "Starting";
  return "Connected";
}

// Eagent names its thread "eagent:<session ID>". Keep the identifier
// verbatim, including leading zeroes, and never infer it from the agent label.
export function eagentSessionId(t: Pick<Thread, "external_id">): string | undefined {
  return /^eagent:([0-9]+)$/.exec(t.external_id ?? "")?.[1];
}

export function sessionProject(t: Thread) {
  for (const path of [t.meta?.project, t.meta?.cwd]) {
    if (typeof path !== "string") continue;
    const name = path.trim().split(/[\\/]+/).filter(Boolean).at(-1);
    if (name && !/^(?:[a-z]:|~|\.{1,2})$/i.test(name) && !/[\r\n]/.test(name)) return { name, path };
  }
}

export type SessionHint = { label: "Project" | "Branch" | "Host" | "Session"; value: string; title: string };

// For repeated subjects, prefer a single field that identifies this row.
// A project may have several checkouts, even on the same machine.
export function sessionHints(threads: Thread[]) {
  const groups = new Map<string, Thread[]>();
  for (const t of threads) {
    const key = threadTitle(t).trim().toLowerCase().replace(/\s+/g, " ");
    const group = groups.get(key);
    if (group) group.push(t);
    else groups.set(key, [t]);
  }
  const hints = new Map<string, SessionHint>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const counts = new Map<string, number>();
    const rows = group.map(t => {
      const project = sessionProject(t);
      const id = eagentSessionId(t);
      const fields: (SessionHint & { key: string })[] = [];
      function add(label: SessionHint["label"], raw: unknown, title?: string) {
        if (typeof raw !== "string" || !raw.trim()) return;
        const value = raw.trim();
        const key = label + ":" + (label === "Branch" ? value : value.toLowerCase());
        fields.push({ label, value, title: title || value, key });
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      add("Project", project?.name, project?.path);
      add("Branch", t.meta?.branch);
      add("Host", t.meta?.host ?? t.meta?.hostname);
      if (id) add("Session", id.length > 6 ? "…" + id.slice(-6) : id, id);
      return { id: t.id, fields };
    });
    for (const { id, fields } of rows) {
      const field = fields.find(f => counts.get(f.key) === 1);
      if (field) hints.set(id, field);
    }
  }
  return hints;
}

export function threadLabel(t: Thread, hint?: SessionHint) {
  return hint ? `${threadTitle(t)} · ${hint.label} ${hint.value}` : threadTitle(t);
}

export type ProjectGroup = { name: string; count: number; unread: number };

// Group sessions by the starting folder name across hosts, like the inbox
// shortcuts. Mentions in other threads and subfolders don't join the group.
export function projectGroups(threads: Thread[]) {
  const groups = new Map<string, ProjectGroup>();
  const recent = threads.filter(t => !t.archived_at && (t.meta?.project || t.meta?.cwd));
  recent.sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at));
  for (const thread of recent) {
    const name = sessionProject(thread)?.name;
    if (!name) continue;
    const key = name.toLowerCase();
    const group = groups.get(key) ?? { name, count: 0, unread: 0 };
    group.count++;
    if (thread.unread_count || thread.pending_questions) group.unread++;
    groups.set(key, group);
  }
  return Array.from(groups.values());
}

/** Only suggest project names that fit the thread search request.
 * A session's starting folder is more stable than its current subfolder. */
export function searchableProjects(threads: Thread[]) {
  return projectGroups(threads).filter(group => Array.from(group.name).length <= 200);
}

// A token may mirror a terminal prompt with sender=user. Older cached
// previews have no origin, so avoid attributing those to either source.
export function replySource(origin: Thread["preview_origin"]): string {
  return origin === "session" ? "You" : origin === "token" ? "Terminal" : "Reply";
}

export function threadTitle(t: Thread): string {
  return t.title || t.agent || "Untitled thread";
}

/** `live` holds the threads whose agent session is running, by id. */
export function inView(t: Thread, view: InboxView, now: number, live: Record<string, unknown> = {}): boolean {
  if (view === "archived") return !!t.archived_at;
  if (t.archived_at) return false;
  if (view === "live") return !!live[t.id];
  if (view === "unread") return t.unread_count > 0 || t.pending_questions > 0;
  if (view === "working") return isWorking(t, now);
  return true;
}

/** Threads that need the user come first; then newest activity. Without
 * `now` and `live` only a waiting question counts. */
export function byAttentionThenActivity(a: Thread, b: Thread, now = 0, live: Record<string, unknown> = {}): number {
  const na = needsUser(a, now, live) ? 1 : 0;
  const nb = needsUser(b, now, live) ? 1 : 0;
  if (na !== nb) return nb - na;
  return byActivity(a, b);
}

function byActivity(a: Thread, b: Thread) {
  if (a.last_activity_at !== b.last_activity_at) return a.last_activity_at < b.last_activity_at ? 1 : -1;
  return a.id < b.id ? 1 : -1;
}

// The app badge includes unread messages and questions, once per thread.
// Back excludes the open conversation and also flags fresh blocked agents.
export function otherAttention(threads: Record<string, Thread>, current: string, now: number, live: Record<string, unknown>, pagedTotal = 0) {
  let count = 0, blockedOnly = 0, needsReply = false;
  for (const t of Object.values(threads)) {
    if (t.muted || t.archived_at) continue;
    const unread = inView(t, "unread", now);
    if (t.id === current) {
      if (unread) pagedTotal--;
      continue;
    }
    if (unread) count++;
    if (needsUser(t, now, live)) {
      needsReply = true;
      if (!unread) blockedOnly++;
    }
  }
  return { count: Math.max(count, pagedTotal) + blockedOnly, needsReply };
}

// The first stop of a pull is always the way back. Use the limited
// space after it for questions and unread conversations. Muted threads
// remain reachable in recency order without taking priority.
export function quickThreads(threads: Thread[], current: string, previous: string | undefined, now: number, live: Record<string, unknown>) {
  function priority(t: Thread) {
    if (t.id === previous) return 0;
    if (t.muted) return 3;
    if (needsUser(t, now, live)) return 1;
    return t.unread_count > 0 ? 2 : 3;
  }
  return threads.filter(t => t.id !== current && !t.archived_at)
    .sort((a, b) => priority(a) - priority(b) || byActivity(a, b));
}

/** The agent's name says something only when the list has more than one. */
export function agentsDiffer(threads: Thread[]): boolean {
  let first: string | null = null;
  for (const t of threads) {
    const a = t.agent.trim();
    if (!a) continue;
    if (first === null) first = a;
    else if (a !== first) return true;
  }
  return false;
}

/** How long an agent has been busy, for a list row: "now", "12m", "2h 05m". */
export function busyFor(since: string, now: number): string {
  const secs = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  if (secs < 60) return "now";
  const m = Math.floor(secs / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

// ---------------------------------------------------------------------------
// Order hold. Agents post while you read, and every post moves its thread to
// the top. Sorting live means the list reshuffles between two taps: you open
// a thread, come back, and the row you meant to open next is somewhere else.
// So the order you last saw is held while you are using the list, and catches
// up with the latest activity once you have left it alone for a while.

/** How long after the reader last touched the list its order stays put. */
export const orderHoldMs = 3 * 60 * 1000;

export interface OrderHold {
  /** Which list this is (view, filter, search); another list starts from the latest order. */
  view: string;
  ids: string[];
  /** When the reader last touched the list, or 0 if they have not. */
  touchedAt: number;
}

/**
 * Returns the ids to show, in order, and the hold to keep for next time.
 * `latest` is the order the list would have if it were sorted right now.
 * While the hold is fresh, threads keep the places they had and threads the
 * hold has not seen go on top; otherwise `latest` is taken as it is.
 */
export function heldOrder(hold: OrderHold | null, view: string, latest: string[], now: number, older?: ReadonlySet<string>): OrderHold {
  // Another list starts from the latest order. The reader is still the same
  // reader, so the time they last touched the screen carries over.
  if (!hold || hold.view !== view) return { view, ids: latest, touchedAt: hold?.touchedAt ?? 0 };
  if (!hold.touchedAt || now - hold.touchedAt >= orderHoldMs) return { view, ids: latest, touchedAt: hold.touchedAt };
  const present = new Set(latest);
  const known = new Set(hold.ids);
  const kept = hold.ids.filter((id) => present.has(id));
  const fresh = latest.filter((id) => !known.has(id));
  // A new live thread goes first. A deliberately loaded history page
  // follows the current list, keeping the reader at the page boundary.
  const ids = older ? [...fresh.filter(id => !older.has(id)), ...kept, ...fresh.filter(id => older.has(id))] : [...fresh, ...kept];
  return { view, ids, touchedAt: hold.touchedAt };
}

/** True when two orders list the same ids in the same places. */
export function sameOrder(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}
