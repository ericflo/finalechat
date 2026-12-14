import { useSyncExternalStore } from "react";
import { quotePrefix, replySummary, type ReplyAttempt } from "./reply";
import { draftPrefix, migrateReply, readReplies, storeReply } from "./replyStorage";
import { forgetListPreview } from "./listPreview";
import { forgetReadingPositions } from "./threadPlace";
import { forgetSearches } from "./searchMemory";
import { forgetUploads, useDraftUploads, type PendingUpload } from "./uploads";
import { api, APIError } from "./api";
import { clientVersion, type MessageRouting } from "./clientCaps";
import { forgetPushSubscription, resyncPushSubscription, setBadge } from "./push";
import { saveStartDraft } from "./startDraft";
import { sessionStarters } from "./sessionStarters";
import { compareTimestamps, serverNow, syncServerTime } from "./time";
import type { Activity, Counts, EagentRoute, LiveSession, Message, Question, Settings, SignupMode, Thread, User } from "./types";

export type Connection = "idle" | "connecting" | "online" | "offline";

export interface Toast {
  id: number;
  text: string;
  detail?: string;
  kind: "info" | "error" | "success";
  action?: { label: string; onClick: () => void };
}

export type ThreadLoad = "ok" | "missing" | "error";

export interface ReplyDraft {
  text: string;
  quote: string;
  replyTo?: string;
  route: EagentRoute | null;
  revision: number;
  attempt?: ReplyAttempt;
}

export const emptyReply: ReplyDraft = { text: "", quote: "", route: null, revision: 0 };

export interface QuestionDraft {
  threadId: string;
  selected: string[];
  text: string;
  action?: "answer" | "dismiss";
}

export interface State {
  /** null while the initial auth check runs; false when signed out. */
  user: User | null | false;
  settings: Settings;
  preferenceWrites: Partial<Record<keyof Settings, { value: boolean; error?: string }>>;
  counts: Counts;
  pushEnabled: boolean;
  attachmentsEnabled: boolean;
  version: string;
  /** Installed by a new worker while this tab was open. Never persisted. */
  readyVersion: string;
  signup: SignupMode;
  connection: Connection;
  /** True when the current state came from the on-device snapshot and has not been confirmed by the server yet. */
  fromSnapshot: boolean;
  threads: Record<string, Thread>;
  archivedLoaded: boolean;
  archivedCursor: string | null;
  /** A page requested by the reader should appear below the rows already shown. */
  olderThreadIds?: ReadonlySet<string>;
  inboxLoaded: boolean;
  inboxProblem: "offline" | "unavailable" | null;
  inboxRetrying: boolean;
  inboxCursor: string | null;
  /** The user paged to the end of the inbox; a refresh must not offer "Load older" again. */
  inboxExhausted: boolean;
  messages: Record<string, Message[]>;
  threadQuestions: Record<string, Question[]>;
  hasOlder: Record<string, boolean>;
  threadLoaded: Record<string, boolean>;
  threadError: Record<string, string>;
  /** Set only after fetching the transcript for this visit. Cached rows
   * can render immediately, but cannot acknowledge unseen messages. */
  readBoundary: { thread: string; after: string | null; through: string; count: number } | null;
  /** Server time of the last status event applied per thread; older activity in any payload is ignored. */
  activitySeen: Record<string, number>;
  pending: Question[];
  /** Shared by the inbox and thread while this tab is open. Never cached on disk. */
  questionDrafts: Record<string, QuestionDraft>;
  toasts: Toast[];
  drafts: Record<string, ReplyDraft>;
  /** Conversations whose agent session is running now, by thread id. */
  live: Record<string, LiveSession>;
  liveCheckedAt: number | null;
  liveProblem: boolean;
  liveDetails: "ready" | "loading" | "error";
  /** Threads whose session was asked to stop from here and has not answered yet. */
  stopping: Record<string, true>;
}

const defaultSettings: Settings = { notify_all_messages: false, remote_mode: false };
const emptyCounts: Counts = { pending_questions: 0, unread_threads: 0, attention: 0 };

const snapshotKey = "fc.snapshot";
let legacyDrafts = new Set<string>();

interface Snapshot {
  user: User;
  settings: Settings;
  counts: Counts;
  threads: Thread[];
  version: string;
  pushEnabled: boolean;
  attachmentsEnabled: boolean;
}

function readSnapshot(): Snapshot | null {
  try {
    const raw = localStorage.getItem(snapshotKey);
    if (!raw) return null;
    const snap = JSON.parse(raw) as Snapshot;
    return snap?.user?.id && Array.isArray(snap.threads) ? snap : null;
  } catch {
    return null;
  }
}

function readDrafts(owner: string): Record<string, ReplyDraft> {
  const { replies, legacy, quotes } = readReplies(owner);
  legacyDrafts = legacy;
  return Object.fromEntries(Array.from(replies, ([id, text]) => [id, { ...emptyReply, text, ...quotes.get(id) }]));
}

// Only hydrate the cached inbox after resolving the account. Until then
// a second tab may have signed in as someone else on the same device.
function inboxState(snapshot?: Snapshot) {
  return {
    counts: snapshot?.counts ?? emptyCounts,
    fromSnapshot: !!snapshot,
    threads: Object.fromEntries((snapshot?.threads ?? []).map((t) => [t.id, t])),
    archivedLoaded: false,
    archivedCursor: null,
    inboxLoaded: !!snapshot,
    inboxProblem: null,
    inboxRetrying: false,
    inboxCursor: null,
    olderThreadIds: undefined,
    inboxExhausted: false,
    messages: {},
    threadQuestions: {},
    hasOlder: {},
    threadLoaded: {},
    threadError: {},
    readBoundary: null,
    activitySeen: {},
    pending: [],
    questionDrafts: {},
    toasts: [],
    drafts: {},
    live: {},
    liveCheckedAt: null,
    liveProblem: false,
    liveDetails: "ready" as const,
    stopping: {},
  };
}

let state: State = {
  ...inboxState(),
  user: null,
  settings: defaultSettings,
  preferenceWrites: {},
  pushEnabled: false,
  attachmentsEnabled: false,
  version: "",
  readyVersion: "",
  signup: "closed",
  connection: "idle",
};

// A request issued by the previous account can finish after sign-out,
// or even after a fresh sign-in to that same account.
let session = 0;
const listeners = new Set<() => void>();
let settingsRevision = 0;

function set(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const next = typeof patch === "function" ? patch(state) : patch;
  if (next.user !== undefined && (!next.user || !state.user || next.user.id !== state.user.id)) {
    session++;
    liveLookup?.abort();
    loading.clear();
    forgetUploads();
    forgetSearches();
    forgetReadingPositions();
    forgetListPreview();
    // Only the stored text can outlive a session. Forget pending requests
    // and recipient choices, including when a session expires mid-send.
    legacyDrafts.clear();
    next.drafts = next.user ? readDrafts(next.user.id) : {};
    next.preferenceWrites = {};
  }
  const user = next.user ?? state.user;
  if (user && next.threads && legacyDrafts.size && !(next.fromSnapshot ?? state.fromSnapshot)) {
    const restored: Record<string, ReplyDraft> = {};
    for (const id of legacyDrafts) {
      if (next.threads[id]?.id !== id) continue;
      legacyDrafts.delete(id);
      const text = migrateReply(user.id, id);
      if (text) restored[id] = { ...emptyReply, text };
    }
    if (Object.keys(restored).length) next.drafts = { ...restored, ...(next.drafts ?? state.drafts) };
  }
  if (next.settings) {
    settingsRevision++;
    // A different client can resolve a failed write. Retire its Retry
    // action so a later change does not bring a stale error back.
    for (const key of Object.keys(state.preferenceWrites) as (keyof Settings)[]) {
      const write = (next.preferenceWrites ?? state.preferenceWrites)[key];
      if (write?.error && write.value === next.settings[key]) {
        next.preferenceWrites = { ...(next.preferenceWrites ?? state.preferenceWrites), [key]: undefined };
      }
    }
  }
  state = { ...state, ...next };
  listeners.forEach((l) => l());
  if ("threads" in next || "counts" in next || "user" in next || "settings" in next) persistSnapshot();
}

export function getState(): State {
  return state;
}

export async function checkForUpdate(signal: AbortSignal) {
  const result = await api.version(signal);
  if (!result || typeof result.version !== "string" || !result.version) throw new Error("Missing server version");
  set({ version: result.version });
  // Checking the server also works without an installed service worker.
  if (navigator.serviceWorker?.controller) {
    void navigator.serviceWorker.getRegistration().then(reg => reg?.update()).catch(() => {});
  }
}

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => selector(state),
    () => selector(state),
  );
}

// ---------------------------------------------------------------------------
// Snapshot: the inbox paints instantly on a cold open, offline or not.

let persistTimer: number | undefined;
let lastSnapshot = "";
/** Set only by a real sign-out (the user's, or a 401): the one case where
 * the on-device snapshot is dropped. A server having a bad minute is not it. */
let signedOut = false;
function persistSnapshot() {
  if (typeof localStorage === "undefined") return;
  window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    try {
      if (!state.user) {
        if (signedOut) {
          lastSnapshot = "";
          localStorage.removeItem(snapshotKey);
        }
        return;
      }
      if (!state.inboxLoaded) return;
      const threads = Object.values(state.threads)
        .filter((t) => !t.archived_at)
        .sort((a, b) => Number(!!b.starred) - Number(!!a.starred) || (a.last_activity_at < b.last_activity_at ? 1 : -1))
        .slice(0, 80)
        // Statuses are ephemeral; a snapshot must not resurrect one.
        .map((t) => ({ ...t, activity: null }));
      const snap: Snapshot = {
        user: state.user,
        settings: state.settings,
        counts: state.counts,
        threads,
        version: state.version,
        pushEnabled: state.pushEnabled,
        attachmentsEnabled: state.attachmentsEnabled,
      };
      const serialized = JSON.stringify(snap);
      // Status lines churn the thread map without changing the snapshot.
      if (serialized === lastSnapshot) return;
      lastSnapshot = serialized;
      localStorage.setItem(snapshotKey, serialized);
    } catch {
      // Storage full or blocked; the app works without it.
    }
  }, 400);
}

// ---------------------------------------------------------------------------
// Toasts

let toastSeq = 0;
export function toast(text: string, kind: Toast["kind"] = "info", action?: Toast["action"], detail?: string): number {
  const id = ++toastSeq;
  set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, kind, action, detail }] }));
  return id;
}

export function dismissToast(id: number) {
  set((s) => (s.toasts.some((t) => t.id === id) ? { toasts: s.toasts.filter((t) => t.id !== id) } : {}));
}

function errorText(err: unknown): string {
  if (err instanceof APIError) return err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong.";
}

function isTransport(err: unknown): boolean {
  return !(err instanceof APIError) || err.status === 0;
}

// ---------------------------------------------------------------------------
// Session

// A new account also needs fresh screen-local state (open editors,
// search results, selected files). Re-enter through the auth check.
function reloadSession() {
  disconnect();
  set({ ...inboxState(), user: null });
  window.clearTimeout(persistTimer);
  window.location.reload();
}

if (typeof window !== "undefined") window.addEventListener("storage", event => {
  if (!state.user || event.key !== snapshotKey) return;
  // Tabs of the same account update this key during ordinary use.
  if (readSnapshot()?.user.id !== state.user.id) reloadSession();
});

/** The server said the session is gone: paint the login form and forget the device's copy. */
function markSignedOut() {
  disconnect();
  starsRequest?.abort();
  signedOut = true;
  sessionStarters.forget();
  saveStartDraft(null);
  set({ ...inboxState(), user: false, settings: defaultSettings });
  setBadge(0);
}

function startSession(user: User, cached: Snapshot | null, offline = false) {
  if (state.user && state.user.id === user.id) return;
  const own = cached?.user.id === user.id ? cached : undefined;
  if (cached && !own) {
    sessionStarters.forget();
    void clearMedia();
    try { localStorage.removeItem(snapshotKey); } catch { /* Storage may be disabled. */ }
    lastSnapshot = "";
    setBadge(0);
  }
  signedOut = false;
  set({
    ...inboxState(own), user, settings: offline && own ? own.settings : user.settings,
    ...(offline && own && { pushEnabled: own.pushEnabled, attachmentsEnabled: own.attachmentsEnabled, version: own.version }),
  });
}

export async function bootstrap(): Promise<void> {
  const cached = readSnapshot();
  const initial = session;
  try {
    const status = await api.authStatus();
    if (session !== initial) return;
    set({ signup: status.signup, pushEnabled: status.push_enabled, attachmentsEnabled: status.attachments_enabled, version: status.version });
    if (!status.authenticated || !status.user) {
      markSignedOut();
      return;
    }
    startSession(status.user, cached);
    const started = session;
    await loadInbox();
    if (started !== session) return;
    connect();
    void resyncPushSubscription();
  } catch (err) {
    if (initial !== session) return;
    if (err instanceof APIError && err.status === 401) {
      markSignedOut();
      return;
    }
    // A transport error or a server restart does not end the last session.
    if (cached) startSession(cached.user, cached, true);
    else if (state.user === null) set({ user: false });
    set({ connection: "offline" });
    if (state.user) connect();
  }
}

export async function signIn(email: string, password: string) {
  const { user } = await api.login({ email, password });
  await enterAccount(user);
}

export async function register(input: { email: string; password: string; display_name?: string; invite_code?: string }) {
  const { user } = await api.register(input);
  // A first-account server closes behind its owner; an open server stays open.
  if (state.signup === "first") set({ signup: "closed" });
  await enterAccount(user);
}

async function enterAccount(user: User) {
  startSession(user, readSnapshot());
  const started = session;
  await loadInbox();
  if (started === session) connect();
}

/** Signs out. Without a network the server session cannot be ended, so the
 * app stays signed in and says so rather than pretending. */
export async function signOut(): Promise<boolean> {
  try {
    await api.logout();
  } catch (err) {
    if (isTransport(err)) {
      set({ connection: "offline" });
      toast("You're offline, so you're still signed in. Try again when you're back online.", "error", { label: "Retry", onClick: () => void signOut() });
      return false;
    }
    // Any HTTP answer means the cookie is gone or useless; wipe locally.
  }
  await forgetAccount();
  return true;
}

/** The server deleted the account (and with it the session); wipe the device's copy. */
export async function accountDeleted(): Promise<void> {
  await forgetAccount();
}

async function forgetAccount(): Promise<void> {
  disconnect();
  await forgetPushSubscription();
  markSignedOut();
  try {
    lastSnapshot = "";
    localStorage.removeItem(snapshotKey);
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(draftPrefix)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
  await clearMedia();
}

async function clearMedia() {
  // Attachment bytes the service worker kept for offline reading belong to
  // the account that just left.
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: "clear-media" });
    if ("caches" in window) await caches.delete("fc-media-v1");
  } catch {
    // ignore
  }
}

export function setUser(user: User) {
  // Profile responses can predate a preference change.
  if (state.user && state.user.id === user.id) set({ user: { ...user, settings: state.settings } });
}

// ---------------------------------------------------------------------------
// Inbox

function applyCounts(counts: Counts) {
  set({ counts });
  // The badge is the number of threads that need the user: one countable thing.
  setBadge(counts.attention ?? counts.pending_questions + counts.unread_threads);
}

/** Where a thread payload came from. Events are post-commit and in stream
 * order, so their status is the truth; a REST response was computed at some
 * point after the request was issued, so its status is compared by the
 * database clock against the one the app holds. */
type RestSource = { kind: "rest"; issuedAt: number; session: number };
type Source = { kind: "event"; at?: string } | RestSource;

/** A REST source stamped now; call it before the fetch it describes. */
function rest(): RestSource {
  return { kind: "rest", issuedAt: serverNow(), session };
}

/** Merges a payload's status line with the held one and says what the
 * watermark (the DB time of the newest status seen) should become. */
function mergeActivity(s: State, t: Thread, source: Source): { thread: Thread; seen?: number } {
  const held = s.threads[t.id]?.activity ?? null;
  const heldAt = held ? new Date(held.at).getTime() : 0;
  if (source.kind === "event") {
    const seen = t.activity ? new Date(t.activity.at).getTime() : source.at ? new Date(source.at).getTime() : undefined;
    return { thread: t, seen };
  }
  if (t.activity) {
    const at = new Date(t.activity.at).getTime();
    // A slower response carrying a status older than the one on screen.
    if (at < heldAt) return { thread: { ...t, activity: held } };
    return { thread: t, seen: at };
  }
  // A null from a request issued before the held status was set says
  // nothing about that status; one issued after it says it is gone.
  if (held && source.issuedAt < heldAt) return { thread: { ...t, activity: held } };
  return { thread: t };
}

function upsertThreads(list: Thread[], source: Source, older = false) {
  if (source.kind === "rest" && source.session !== session) return;
  set((s) => {
    const threads = { ...s.threads };
    const activitySeen = { ...s.activitySeen };
    for (const t of list) {
      const m = mergeActivity(s, t, source);
      threads[t.id] = m.thread;
      if (m.seen !== undefined) activitySeen[t.id] = Math.max(activitySeen[t.id] ?? 0, m.seen);
    }
    return { threads, activitySeen, olderThreadIds: older ? new Set(list.map(t => t.id)) : undefined };
  });
}

let starsRequest: AbortController | undefined;

// Only a paginated inbox needs another request. Keep its ordinary cursor
// intact, even if a favorite is hundreds of threads back in history.
async function loadStars(user: string, signal: AbortSignal) {
  const source = rest();
  const existing = state.threads;
  const found = new Map<string, Thread>();
  let cursor: string | undefined;
  do {
    const page = await api.listThreads({ starred: true, cursor, limit: 200 }, signal);
    if (signal.aborted || !state.user || state.user.id !== user) return;
    for (const thread of page.threads) {
      // During rollout an older server can ignore the new query parameter.
      if (!thread.starred) return;
      found.set(thread.id, thread);
    }
    cursor = page.next_cursor;
  } while (cursor);

  // Leave alone anything edited or deleted while the pages were loading.
  const changes = [...found.values()].filter(t => existing[t.id] === state.threads[t.id]);
  for (const t of Object.values(existing)) {
    if (t.starred && !t.archived_at && !found.has(t.id) && state.threads[t.id] === t) {
      changes.push({ ...t, starred: false });
    }
  }
  if (changes.length) upsertThreads(changes, source, true);
}

// Restore individual drafts outside the first page without walking the
// archive. Keep these background lookups bounded and out of pagination.
// No reply text is transmitted. A failed lookup leaves the draft intact.
async function restoreDraftThreads(skip: Set<string>) {
  const source = rest();
  const hasDraft = (id: string) => !!state.drafts[id] || legacyDrafts.has(id);
  const candidates = new Set([...Object.keys(state.drafts), ...legacyDrafts]);
  const ids = [...candidates].filter(id => !state.threads[id] && !skip.has(id));
  const pending = ids.values();
  async function worker() {
    for (const id of pending) {
      if (source.session !== session) return;
      if (!hasDraft(id) || state.threads[id]) continue;
      try {
        const { thread } = await api.getThread(id);
        if (thread?.id === id && hasDraft(id) && !state.threads[id]) upsertThreads([thread], source, true);
      } catch {
        // Offline or deleted elsewhere. Don't resurrect a row from cache.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, ids.length) }, worker));
}

// A foreground refresh, manual retry and reconnect can overlap. Only the
// most recent result should determine the list and its recovery controls.
let inboxRequest = 0;
export async function loadInbox(): Promise<void> {
  const request = ++inboxRequest;
  if (state.inboxProblem) set({ inboxRetrying: true });
  const preferencesAtStart = settingsRevision;
  const source = rest();
  try {
    const [threads, pending, me] = await Promise.all([api.listThreads({ limit: 100 }), api.listPendingQuestions(), api.me()]);
    if (request !== inboxRequest || source.session !== session || !state.user) return;
    if (me.user.id !== state.user.id) {
      // Another tab changed the session cookie. The parallel requests
      // may span both accounts. Discard the whole batch and start fresh.
      reloadSession();
      return;
    }
    const firstLoad = !state.inboxLoaded || state.fromSnapshot;
    const page = threads.threads;
    const oldest = page.length ? page[page.length - 1]!.last_activity_at : "";
    // A page with more behind it says nothing about older threads; a page
    // that ends the list is the whole list, and anything active it lacks was
    // archived or deleted elsewhere.
    const partial = !!threads.next_cursor;
    set((s) => {
      const merged: Record<string, Thread> = {};
      const activitySeen = { ...s.activitySeen };
      for (const t of Object.values(s.threads)) {
        if (t.archived_at || (partial && oldest && t.last_activity_at < oldest)) merged[t.id] = t;
      }
      for (const t of page) {
        const m = mergeActivity(s, t, source);
        merged[t.id] = m.thread;
        if (m.seen !== undefined) activitySeen[t.id] = Math.max(activitySeen[t.id] ?? 0, m.seen);
      }
      return {
        threads: merged,
        activitySeen,
        inboxLoaded: true,
        inboxProblem: null,
        inboxRetrying: false,
        fromSnapshot: false,
        // A refresh keeps the cursor from the deepest page already loaded,
        // and offers nothing once the user has reached the end.
        inboxCursor: s.inboxExhausted ? null : s.inboxLoaded && !s.fromSnapshot && s.inboxCursor !== null ? s.inboxCursor : (threads.next_cursor ?? null),
        pending: pending.questions,
        user: me.user,
        ...(preferencesAtStart === settingsRevision ? { settings: me.user.settings } : {}),
        pushEnabled: me.push_enabled,
        attachmentsEnabled: me.attachments_enabled,
        version: me.version,
      };
    });
    applyCounts(me.counts);
    if (partial && !liveLookup) void loadLiveThreads();
    starsRequest?.abort();
    if (partial && page[0]?.starred !== undefined) {
      starsRequest = new AbortController();
      // The first page remains usable offline. A refresh retries favorites.
      void loadStars(me.user.id, starsRequest.signal).catch(() => {});
    }
    // A pending question whose thread is archived or past the first page
    // still needs its thread for the card's name and link.
    const missing = pending.questions.map((q) => q.thread_id).filter((id, i, all) => !state.threads[id] && all.indexOf(id) === i);
    const lookups = missing.slice(0, 10);
    if (firstLoad) void restoreDraftThreads(new Set(lookups));
    for (const id of lookups) {
      const source = rest();
      api
        .getThread(id)
        .then((r) => upsertThreads([r.thread], source))
        .catch(() => {});
    }
  } catch (err) {
    if (request !== inboxRequest || source.session !== session) return;
    if (err instanceof APIError && err.status === 401) {
      markSignedOut();
      return;
    }
    const offline = isTransport(err);
    set({
      inboxProblem: offline ? "offline" : "unavailable",
      inboxRetrying: false,
      ...(offline && { connection: "offline" }),
    });
  }
}

export async function loadMoreThreads(archived: boolean, signal: AbortSignal): Promise<void> {
  const cursor = archived ? state.archivedCursor : state.inboxCursor;
  if (!cursor && (!archived || state.archivedLoaded)) return;
  const source = rest();
  const res = await api.listThreads({ archived, limit: 100, cursor: cursor ?? undefined }, signal);
  if (signal.aborted || source.session !== session) return;
  upsertThreads(res.threads, source, !!cursor);
  if (archived) set({ archivedLoaded: true, archivedCursor: res.next_cursor ?? null });
  else set({ inboxCursor: res.next_cursor ?? null, inboxExhausted: !res.next_cursor });
}

type SearchPage = { ids: Set<string>; active?: string; archived?: string };

/** Keep the two cursors independent. A missing next cursor means that
 * source is exhausted and must not start over when the other advances. */
export async function searchThreads(q: string, signal: AbortSignal, previous?: SearchPage): Promise<SearchPage> {
  const source = rest();
  const [active, archived] = await Promise.all([
    !previous || previous.active ? api.listThreads({ q, cursor: previous?.active, limit: 100 }, signal) : null,
    !previous || previous.archived ? api.listThreads({ q, archived: true, cursor: previous?.archived, limit: 100 }, signal) : null,
  ]);
  const hits = [...(active?.threads ?? []), ...(archived?.threads ?? [])];
  // Even the first remote page can arrive after local results are visible.
  // Treat discoveries as history so they don't displace a pending tap.
  if (!signal.aborted) upsertThreads(hits, source, true);
  const ids = new Set(previous?.ids);
  for (const t of hits) ids.add(t.id);
  return { ids, active: active?.next_cursor, archived: archived?.next_cursor };
}

// ---------------------------------------------------------------------------
// Thread

/** Threads whose page is in flight, with what the stream delivered for them
 * meanwhile; a message that lands during the fetch is merged, not lost until
 * the next foreground. */
const loading = new Map<string, { messages: Message[]; questions: Question[] }>();

/** (created_at, id) order, the server's. */
function after(a: { created_at: string; id: string }, b: { created_at: string; id: string }): boolean {
  const order = compareTimestamps(a.created_at, b.created_at);
  return order > 0 || (order === 0 && a.id > b.id);
}

function readBoundary(s: State, thread: Thread) {
  if (s.readBoundary || currentThreadId() !== thread.id) return s.readBoundary;
  const count = thread.unread_count;
  return { thread: thread.id, after: count ? thread.last_read_at : null, through: thread.last_activity_at, count };
}

export async function loadThread(id: string): Promise<ThreadLoad> {
  const source = rest();
  const visit = currentVisit;
  const buffered = { messages: [] as Message[], questions: [] as Question[] };
  loading.set(id, buffered);
  try {
    const [thread, messages, questions] = await Promise.all([api.getThread(id), api.listMessages(id, { limit: 100 }), api.listThreadQuestions(id)]);
    if (source.session !== session || visit !== currentVisit || loading.get(id) !== buffered) return "error";
    set((s) => {
      const errors = { ...s.threadError };
      delete errors[id];
      // The page is the truth for its window; anything newer than its last
      // row that arrived meanwhile (or was already held) is kept after it.
      const page = messages.messages;
      const ids = new Set(page.map((m) => m.id));
      const last = page[page.length - 1];
      const extra = new Map<string, Message>();
      for (const m of [...(s.messages[id] ?? []), ...buffered.messages]) {
        if (!ids.has(m.id) && !m.deleted && (!last || after(m, last))) extra.set(m.id, m);
      }
      const merged = [...page, ...Array.from(extra.values()).sort((a, b) => (after(a, b) ? 1 : -1))];
      // Questions only move from pending to a final state, so the final one wins.
      const qs = new Map(questions.questions.map((q) => [q.id, q]));
      for (const q of buffered.questions) {
        const have = qs.get(q.id);
        if (!have || have.status === "pending") qs.set(q.id, q);
      }
      const m = mergeActivity(s, thread.thread, source);
      return {
        threads: { ...s.threads, [id]: m.thread },
        activitySeen: m.seen !== undefined ? { ...s.activitySeen, [id]: Math.max(s.activitySeen[id] ?? 0, m.seen) } : s.activitySeen,
        messages: { ...s.messages, [id]: merged },
        hasOlder: { ...s.hasOlder, [id]: messages.has_more },
        threadQuestions: { ...s.threadQuestions, [id]: Array.from(qs.values()) },
        threadLoaded: { ...s.threadLoaded, [id]: true },
        threadError: errors,
        readBoundary: readBoundary(s, thread.thread),
      };
    });
    return "ok";
  } catch (err) {
    if (source.session !== session || visit !== currentVisit || loading.get(id) !== buffered) return "error";
    if (err instanceof APIError && err.status === 404) {
      // Deleted elsewhere: the row must not linger as a ghost in the inbox.
      forgetThread(id);
      return "missing";
    }
    set((s) => ({ threadError: { ...s.threadError, [id]: isTransport(err) ? "You're offline." : errorText(err) } }));
    return "error";
  } finally {
    if (loading.get(id) === buffered) loading.delete(id);
  }
}

/** Brings an open thread up to date without discarding what is loaded. */
export async function refreshThread(id: string): Promise<ThreadLoad> {
  const current = state.messages[id];
  if (!current || !state.threadLoaded[id]) {
    return loadThread(id);
  }
  const last = current[current.length - 1];
  const source = rest();
  const visit = currentVisit;
  try {
    const [thread, questions, newer] = await Promise.all([
      api.getThread(id),
      api.listThreadQuestions(id),
      last ? api.listMessages(id, { after: last.id, limit: 200 }) : api.listMessages(id, { limit: 100 }),
    ]);
    if (source.session !== session || visit !== currentVisit) return "error";
    for (const message of newer.messages) if (message.deleted) removeMessage(id, message.id);
    if (newer.has_more && last) {
      // Too much happened; start over from the newest page.
      return loadThread(id);
    }
    set((s) => {
      const list = s.messages[id] ?? [];
      // A catch-up page carries tombstones for messages deleted meanwhile.
      const gone = new Set(newer.messages.filter((m) => m.deleted).map((m) => m.id));
      const fresh = newer.messages.filter((m) => !m.deleted);
      const seen = new Set(list.map((m) => m.id));
      const merged = last ? [...list.filter((m) => !gone.has(m.id)), ...fresh.filter((m) => !seen.has(m.id))] : fresh;
      const errors = { ...s.threadError };
      delete errors[id];
      const m = mergeActivity(s, thread.thread, source);
      return {
        threads: { ...s.threads, [id]: m.thread },
        activitySeen: m.seen !== undefined ? { ...s.activitySeen, [id]: Math.max(s.activitySeen[id] ?? 0, m.seen) } : s.activitySeen,
        messages: { ...s.messages, [id]: merged },
        hasOlder: last ? s.hasOlder : { ...s.hasOlder, [id]: newer.has_more },
        threadQuestions: { ...s.threadQuestions, [id]: questions.questions },
        threadError: errors,
        readBoundary: readBoundary(s, thread.thread),
      };
    });
    return "ok";
  } catch (err) {
    if (source.session !== session || visit !== currentVisit) return "error";
    if (err instanceof APIError && err.status === 404) {
      set((s) => ({ threadError: { ...s.threadError, [id]: "gone" } }));
      forgetThread(id);
      return "missing";
    }
    // The stream reconnect will try again, or the reader can retry now.
    return "error";
  }
}

export async function loadOlderMessages(id: string, limit = 100): Promise<number> {
  const current = state.messages[id] ?? [];
  const first = current[0];
  if (!first) return 0;
  const started = session;
  const visit = currentVisit;
  const res = await api.listMessages(id, { before: first.id, limit });
  if (started !== session || visit !== currentVisit || state.messages[id]?.[0]?.id !== first.id) return 0;
  set((s) => ({
    messages: { ...s.messages, [id]: [...res.messages, ...(s.messages[id] ?? [])] },
    hasOlder: { ...s.hasOlder, [id]: res.has_more },
  }));
  return res.messages.length;
}

// The opening receipt can still be on the wire when the reader chooses
// an earlier message. Send that explicit change after all prior receipts.
const pendingReads = new Map<Promise<unknown>, string>();

function applyReadReceipt(thread: Thread, source: RestSource, before: Thread | undefined) {
  const current = state.threads[thread.id];
  // A live event with this same server marker already reflects the write.
  // It can include additional messages or a newer preview. A deleted
  // thread should also stay gone when the response finally arrives.
  if (current && (current === before || current.last_read_at !== thread.last_read_at)) {
    upsertThreads([thread], source);
  }
}

export async function markRead(id: string): Promise<void> {
  const t = state.threads[id];
  if (!t || t.unread_count === 0) return;
  // Optimistic.
  set((s) => ({ threads: { ...s.threads, [id]: { ...t, unread_count: 0, last_read_at: new Date(serverNow()).toISOString() } } }));
  try {
    const source = rest();
    const before = state.threads[id];
    const request = api.markRead(id);
    pendingReads.set(request, id);
    const res = await request.finally(() => pendingReads.delete(request));
    if (source.session !== session) return;
    applyReadReceipt(res.thread, source, before);
    const counts = await api.counts();
    if (source.session === session) applyCounts(counts.counts);
  } catch {
    // Will reconcile on next load.
  }
}

export async function markUnread(id: string, message?: string): Promise<void> {
  const started = session;
  const reads = [...pendingReads].filter(([, thread]) => thread === id);
  if (reads.length) await Promise.allSettled(reads.map(([request]) => request));
  if (started !== session) return;
  const source = rest();
  const before = state.threads[id];
  const res = await api.markUnread(id, message);
  if (source.session !== session) return;
  applyReadReceipt(res.thread, source, before);
  void refreshCounts(source);
}

export class AlreadyPostedError extends Error {
  constructor() {
    super("That reply was already posted; nothing new was sent.");
  }
}

export async function sendMessage(threadId: string, body: string, attachments: string[] = [], clientKey?: string, routing?: MessageRouting, replyTo?: string): Promise<void> {
  const source = rest();
  const res = await api.sendMessage(threadId, body, attachments, clientKey, routing, replyTo);
  if (source.session !== session) return;
  appendMessage(res.message);
  upsertThreads([res.thread], source);
  // A replay of an earlier post: if what was typed differs, the server holds
  // the old text and this send must not look like a success.
  if (res.created === false && (res.message.body !== body || res.message.meta["finalechat.reply_to"] !== replyTo)) throw new AlreadyPostedError();
}

// Redelivery makes a separate message. It never borrows the composer's
// contents, attachment queue or client key, even on a transport retry.
export async function retryRelayMessage(message: Message, target: string) {
  const source = rest();
  try {
    const result = await api.retryRelayMessage(message.id, target);
    if (source.session !== session) return;
    appendMessage(result.message);
    upsertThreads([result.thread], source);
  } catch (err) {
    if (source.session === session && err instanceof APIError && (err.status === 409 || err.status === 404)) {
      void refreshThread(message.thread_id);
    }
    throw err;
  }
}

// A preview reads a small tail without opening the thread or marking
// it read. Forward arrivals even when no transcript has been opened.
const messageListeners = new Set<(message: Message) => void>();
export function onMessageAdded(fn: (message: Message) => void) {
  messageListeners.add(fn);
  return () => { messageListeners.delete(fn); };
}

function appendMessage(m: Message) {
  for (const listener of messageListeners) listener(m);
  loading.get(m.thread_id)?.messages.push(m);
  set((s) => {
    const list = s.messages[m.thread_id];
    if (!list) return {};
    if (list.some((x) => x.id === m.id)) return {};
    return { messages: { ...s.messages, [m.thread_id]: [...list, m] } };
  });
}

// A linked message and the Saved screen can be outside the loaded thread
// window. Notify those views too, without adding a new row to the timeline.
type BookmarkChange = { thread: string; id: string; saved: boolean };
const bookmarkListeners = new Set<(change: BookmarkChange) => void>();
export function onBookmarkChange(fn: (change: BookmarkChange) => void) {
  bookmarkListeners.add(fn);
  return () => { bookmarkListeners.delete(fn); };
}

function applyBookmark(thread: string, id: string, saved: boolean) {
  const list = state.messages[thread];
  if (list?.some(m => m.id === id && !!m.saved !== saved)) {
    set({ messages: { ...state.messages, [thread]: list.map(m => m.id === id ? { ...m, saved } : m) } });
  }
  for (const fn of bookmarkListeners) fn({ thread, id, saved });
}

export async function saveMessage(id: string, saved: boolean) {
  const user = state.user;
  const result = await api.setMessageSaved(id, saved);
  if (!user || !state.user || user.id !== state.user.id) return false;
  applyBookmark(result.thread_id, result.message_id, result.saved);
  return true;
}

const messageRemovalListeners = new Set<(thread: string, id: string) => void>();
export function onMessageRemoved(fn: (thread: string, id: string) => void) {
  messageRemovalListeners.add(fn);
  return () => { messageRemovalListeners.delete(fn); };
}
function removeMessage(threadId: string, id: string) {
  for (const listener of messageRemovalListeners) listener(threadId, id);
  set((s) => {
    const list = s.messages[threadId];
    if (!list || !list.some((m) => m.id === id)) return {};
    return { messages: { ...s.messages, [threadId]: list.filter((m) => m.id !== id) } };
  });
}

function upsertQuestion(q: Question) {
  loading.get(q.thread_id)?.questions.push(q);
  set((s) => {
    const list = s.threadQuestions[q.thread_id];
    let threadQuestions = s.threadQuestions;
    if (list) {
      const idx = list.findIndex((x) => x.id === q.id);
      const next = idx >= 0 ? list.map((x) => (x.id === q.id ? q : x)) : [...list, q];
      threadQuestions = { ...s.threadQuestions, [q.thread_id]: next };
    }
    let pending = s.pending.filter((x) => x.id !== q.id);
    if (q.status === "pending") pending = [q, ...pending];
    if (q.status === "pending" || !s.questionDrafts[q.id]) return { threadQuestions, pending };
    const questionDrafts = { ...s.questionDrafts };
    delete questionDrafts[q.id];
    return { threadQuestions, pending, questionDrafts };
  });
}

/** Merges a status line into its thread. The watermark is the status's own
 * time (the database clock); a clear has none, so it uses the event's. */
function applyActivity(threadId: string, activity: Activity | null, at?: string) {
  set((s) => {
    const t = s.threads[threadId];
    if (!t) return {};
    const when = activity ? new Date(activity.at).getTime() : at ? new Date(at).getTime() : serverNow();
    if (when < (s.activitySeen[threadId] ?? 0)) return {};
    return { threads: { ...s.threads, [threadId]: { ...t, activity } }, activitySeen: { ...s.activitySeen, [threadId]: when } };
  });
}

// The write is already confirmed. A slow badge refresh shouldn't delay
// feedback or keep the actions sheet or a question card busy.
async function refreshCounts(source: RestSource) {
  const counts = await api.counts().catch(() => null);
  if (counts && source.session === session) applyCounts(counts.counts);
}

export async function answerQuestion(id: string, answer: { selected: string[]; text?: string }): Promise<Thread | null> {
  const source = rest();
  const res = await api.answerQuestion(id, answer);
  if (source.session !== session) return null;
  upsertQuestion(res.question);
  appendMessage(res.message);
  upsertThreads([res.thread], source);
  void refreshCounts(source);
  return res.thread;
}

export async function dismissQuestion(id: string): Promise<boolean> {
  const source = rest();
  const res = await api.dismissQuestion(id);
  if (source.session !== session) return false;
  upsertQuestion(res.question);
  void refreshCounts(source);
  return true;
}

export async function updateThread(id: string, patch: { title?: string; agent?: string; archived?: boolean; muted?: boolean; starred?: boolean; description?: string; summary?: string }): Promise<void> {
  const source = rest();
  const res = await api.updateThread(id, patch);
  if (source.session !== session) return;
  if (patch.starred !== undefined && res.thread.starred !== patch.starred) {
    throw new Error("Couldn’t save this star. Refresh and try again.");
  }
  upsertThreads([res.thread], source);
  if (patch.archived !== undefined) {
    const counts = await api.counts().catch(() => null);
    if (counts && source.session === session) applyCounts(counts.counts);
  }
}

export async function deleteThread(id: string): Promise<void> {
  await api.deleteThread(id);
  forgetThread(id);
}

export type BulkChange = { archived: boolean } | { muted: boolean } | { mark_read: true } | { delete: true };
export type BulkResult = { changed: string[]; remaining: string[]; error?: string };

/** The API accepts 100 ids per request. Apply one page at a time and stop
 * on the first error. Only confirmed ids can be offered for Undo, and a
 * failed delete always requires a new user action to try again. */
export async function changeThreads(ids: string[], change: BulkChange, progress?: (done: number) => void): Promise<BulkResult> {
  const user = state.user && state.user.id;
  const changed: string[] = [];
  let processed = 0;
  const sameUser = () => state.user && state.user.id === user;
  try {
    while (processed < ids.length) {
      if (!sameUser()) throw new Error("Session changed.");
      const batch = ids.slice(processed, processed + 100);
      const source = rest();
      const res = await api.bulkThreads({ ids: batch, ...change });
      if (!sameUser()) throw new Error("Session changed.");
      if (res.threads.length) upsertThreads(res.threads, source);
      const returned = new Set(res.threads.map(t => t.id));
      // Delete also forgets ids already gone. Other actions only update
      // the rows the server returned and leave local drafts alone.
      if ("delete" in change) forgetThreads(batch.filter(id => !returned.has(id)));
      changed.push(...("delete" in change ? res.deleted : returned));
      processed += batch.length;
      progress?.(processed);
    }
    return { changed, remaining: [] };
  } catch (e) {
    return { changed, remaining: ids.slice(processed), error: errorText(e) };
  } finally {
    if (processed && sameUser()) {
      const res = await api.counts().catch(() => api.me().catch(() => null));
      if (res && sameUser()) applyCounts(res.counts);
    }
  }
}

const threadRemovalListeners = new Set<(id: string) => void>();
export function onThreadRemoved(fn: (id: string) => void) {
  threadRemovalListeners.add(fn);
  return () => { threadRemovalListeners.delete(fn); };
}

function forgetThread(id: string) {
  forgetThreads([id]);
}

function forgetThreads(ids: string[]) {
  if (!ids.length) return;
  const gone = new Set(ids);
  forgetUploads(gone);
  for (const id of gone) for (const fn of threadRemovalListeners) fn(id);
  set((s) => {
    const threads = { ...s.threads };
    const drafts = { ...s.drafts };
    const live = { ...s.live };
    const messages = { ...s.messages };
    const threadQuestions = { ...s.threadQuestions };
    const threadLoaded = { ...s.threadLoaded };
    for (const id of gone) {
      delete threads[id];
      delete live[id];
      delete drafts[id];
      delete messages[id];
      delete threadQuestions[id];
      delete threadLoaded[id];
    }
    const questionDrafts = { ...s.questionDrafts };
    for (const [key, draft] of Object.entries(questionDrafts)) {
      if (gone.has(draft.threadId)) delete questionDrafts[key];
    }
    return { threads, live, drafts, questionDrafts, messages, threadQuestions, threadLoaded, pending: s.pending.filter((q) => !gone.has(q.thread_id)) };
  });
  if (state.user) for (const id of gone) {
    legacyDrafts.delete(id);
    storeReply(state.user.id, id, "");
  }
}

// Keep the proposed value out of the offline snapshot. Each switch owns
// one in-flight write, shared by Settings and the inbox across navigation.
export function usePreference(key: keyof Settings) {
  const confirmed = useStore(s => s.settings[key]);
  const write = useStore(s => s.preferenceWrites[key]);
  const saving = !!write && !write.error;
  const error = write?.value !== confirmed ? write?.error : undefined;
  return { on: saving ? write.value : confirmed, saving, error };
}

export async function updatePreference(key: keyof Settings, value: boolean): Promise<boolean> {
  const previous = state.preferenceWrites[key];
  if (!state.user || (previous && !previous.error)) return false;
  const write = { value };
  set({ preferenceWrites: { ...state.preferenceWrites, [key]: write } });
  try {
    const res = await api.updateSettings({ [key]: value });
    if (state.preferenceWrites[key] !== write) return false;
    // The rest of this response may already be stale. In particular, the
    // other switch can have finished saving while this request was in flight.
    set({
      settings: { ...state.settings, [key]: res.settings[key] },
      preferenceWrites: { ...state.preferenceWrites, [key]: undefined },
    });
    return true;
  } catch (err) {
    if (state.preferenceWrites[key] !== write) return false;
    set({ preferenceWrites: { ...state.preferenceWrites, [key]: { value, error: errorText(err) } } });
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Question drafts survive in-app navigation. Message drafts also survive eviction.

export interface DraftPreview {
  kind: "draft" | "sending" | "uploading" | "failed";
  label: string;
  text: string;
}

export function useDraftPreview(thread: string): DraftPreview | null {
  const draft = useStore(s => s.drafts[thread]);
  return draftPreview(draft, useDraftUploads(thread));
}

export function draftPreview(draft: ReplyDraft | undefined, uploads: PendingUpload[]): DraftPreview | null {
  const attempt = draft?.attempt;
  // The current edit can be a follow-up. Label the actual outgoing
  // message even if the user has already typed something else.
  if (attempt && !attempt.dismissed) {
    return {
      kind: attempt.error ? "failed" : "sending",
      label: attempt.error ? "Send failed" : "Sending",
      text: attempt.summary,
    };
  }
  const failed = uploads.filter(u => u.error);
  if (failed.length) return { kind: "failed", label: "Upload failed", text: replySummary("", failed) };
  if (uploads.some(u => !u.attachment)) {
    return { kind: "uploading", label: "Uploading", text: replySummary("", uploads.filter(u => !u.attachment)) };
  }
  const reply = draft?.text.slice(quotePrefix(draft.quote).length).trim();
  const text = replySummary(reply || (draft?.quote ? `Reply to “${draft.quote}”` : ""), uploads);
  return text ? { kind: "draft", label: "Draft", text } : null;
}

export function setQuestionDraft(id: string, draft: QuestionDraft | null) {
  const questionDrafts = { ...state.questionDrafts };
  if (draft && (draft.action || draft.selected.length || draft.text)) questionDrafts[id] = draft;
  else delete questionDrafts[id];
  set({ questionDrafts });
}

// Persist editable Markdown and its quote link. Routing, in-flight
// sends and retry keys are shared within the tab across thread switches.
export function saveReplyText(threadId: string) {
  if (!state.user || !state.threads[threadId]) return;
  const draft = state.drafts[threadId];
  storeReply(state.user.id, threadId, draft?.text ?? "", draft);
}

export function editReply(threadId: string, patch: Partial<Omit<ReplyDraft, "revision">>) {
  const previous = state.drafts[threadId] ?? emptyReply;
  const next = { ...previous, ...patch };
  if (!next.quote) next.replyTo = undefined;
  if (patch.text !== undefined || next.replyTo !== previous.replyTo) next.revision++;
  const drafts = { ...state.drafts };
  if (next.text || next.route || next.attempt) drafts[threadId] = next;
  else delete drafts[threadId];
  set({ drafts });
}

export function confirmReply(threadId: string, attempt: ReplyAttempt, sent: ReplyDraft) {
  const current = state.drafts[threadId];
  if (current?.attempt !== attempt) return;
  if (current.revision === sent.revision && current.text.trim() === attempt.body) {
    editReply(threadId, { text: "", quote: "", route: current.route === sent.route ? null : current.route, attempt: undefined });
    saveReplyText(threadId);
  } else {
    editReply(threadId, { attempt: undefined });
  }
}

// ---------------------------------------------------------------------------
// Live updates

let source: EventSource | null = null;
let reconnectTimer: number | undefined;
let reconnectDelay = 1000;
let wantConnection = false;
let lastEventAt = 0;
let hiddenSince = 0;

/** The server pings every 20 seconds; silence for longer means the socket is dead. */
const staleAfter = 45000;

export function connect() {
  if (!state.user) return;
  wantConnection = true;
  if (source) return;
  set({ connection: "connecting" });
  void refreshLive();
  const es = new EventSource("/api/v1/events");
  source = es;
  lastEventAt = Date.now();

  es.addEventListener("ready", (ev) => {
    if (source !== es) return;
    reconnectDelay = 1000;
    lastEventAt = Date.now();
    set({ connection: "online" });
    try {
      const data = JSON.parse((ev as MessageEvent).data) as { counts: Counts; at?: string };
      syncServerTime(data.at);
      applyCounts(data.counts);
    } catch {
      // ignore
    }
    // Catch up on anything that happened while disconnected.
    void loadInbox();
    void refreshLive();
    const openThread = currentThreadId();
    if (openThread) void refreshThread(openThread);
  });

  es.addEventListener("ping", (ev) => {
    if (source !== es) return;
    lastEventAt = Date.now();
    try {
      syncServerTime((JSON.parse((ev as MessageEvent).data) as { at?: string }).at);
    } catch {
      // ignore
    }
  });

  const withPayload = (name: string, fn: (d: EventPayload) => void) => {
    es.addEventListener(name, (ev) => {
      if (source !== es) return;
      lastEventAt = Date.now();
      try {
        const data = JSON.parse((ev as MessageEvent).data) as EventPayload;
        syncServerTime(data.at);
        fn(data);
        if (data.counts) applyCounts(data.counts);
      } catch {
        // ignore malformed events
      }
    });
  };

  const event = (d: EventPayload): Source => ({ kind: "event", at: d.at });
  withPayload("thread.created", (d) => d.thread && upsertThreads([d.thread], event(d)));
  withPayload("thread.updated", (d) => d.thread && upsertThreads([d.thread], event(d)));
  withPayload("thread.activity", (d) => d.thread_id && applyActivity(d.thread_id, d.activity ?? null, d.at));
  withPayload("thread.deleted", (d) => d.thread_id && forgetThread(d.thread_id));
  withPayload("message.created", (d) => {
    if (d.message) appendMessage(d.message);
    if (d.thread) upsertThreads([d.thread], event(d));
  });
  withPayload("message.saved", d => {
    if (d.message_id && d.thread_id && typeof d.saved === "boolean") applyBookmark(d.thread_id, d.message_id, d.saved);
  });
  withPayload("message.deleted", (d) => {
    if (d.message_id && d.thread) removeMessage(d.thread.id, d.message_id);
    if (d.thread) upsertThreads([d.thread], event(d));
  });
  for (const name of ["question.created", "question.answered", "question.cancelled", "question.expired", "question.dismissed"]) {
    withPayload(name, (d) => {
      if (d.question) upsertQuestion(d.question);
      if (d.thread) upsertThreads([d.thread], event(d));
    });
  }
  withPayload("settings.updated", (d) => d.settings && set({ settings: d.settings }));
  // A session starting or stopping republishes its resource or changes its
  // connector's grants; either may change which sessions are running.
  for (const name of ["settings-resource.updated", "connector.updated"]) withPayload(name, () => scheduleLiveRefresh());
  es.addEventListener("reconnect", () => {
    if (source !== es) return;
    scheduleReconnect(500);
  });
  es.onerror = () => {
    if (source !== es) return;
    scheduleReconnect(reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 30000);
  };
}

interface EventPayload {
  at?: string;
  thread?: Thread;
  thread_id?: string;
  message_id?: string;
  saved?: boolean;
  activity?: Activity | null;
  message?: Message;
  question?: Question;
  settings?: Settings;
  counts?: Counts;
}

function scheduleReconnect(delay: number) {
  if (source) {
    source.close();
    source = null;
  }
  set({ connection: "offline" });
  window.clearTimeout(reconnectTimer);
  if (!wantConnection) return;
  reconnectTimer = window.setTimeout(() => {
    if (wantConnection && document.visibilityState !== "hidden") connect();
    else if (wantConnection) scheduleReconnect(5000);
  }, delay);
}

/** Reconnects now and refreshes; for the "Reconnecting… tap to retry" strip. */
export function retryConnection() {
  reconnectDelay = 1000;
  if (state.user === null || state.user === false) {
    void bootstrap();
    return;
  }
  wantConnection = true;
  scheduleReconnect(0);
}

export function disconnect() {
  wantConnection = false;
  window.clearTimeout(reconnectTimer);
  if (source) {
    source.close();
    source = null;
  }
  set({ connection: "idle" });
}

// Identity distinguishes two visits to the same thread. An older response
// cannot set the new visit's unread boundary or replace its transcript.
let currentVisit: { id: string } | null = null;
export function setCurrentThread(id: string | null) {
  if (currentThreadId() === id) return;
  currentVisit = id === null ? null : { id };
  if (state.readBoundary) set({ readBoundary: null });
}
function currentThreadId() {
  return currentVisit?.id ?? null;
}

// ---------------------------------------------------------------------------
// Running sessions. Starting or stopping one arrives as an event; an agent
// that simply goes away (its connector lapses) does not, so the list is also
// read again every so often while the app is on screen.

// Restore older board choices only after the signed-in inbox has loaded.
export async function restoreBoardThreads(ids: string[], signal: AbortSignal) {
  if (!state.inboxCursor || !state.user) return;
  const missing = ids.filter(id => !state.threads[id]);
  if (!missing.length) return;
  const source = rest();
  const { threads } = await api.lookupThreads(missing, signal);
  if (signal.aborted || source.session !== session) return;
  const found = threads.filter(t => missing.includes(t.id) && !state.threads[t.id]);
  if (found.length) upsertThreads(found, source, true);
}

// A connected session may not have posted recently. Fill only the gaps
// in a paged inbox without fetching message history or moving its cursor.
let liveLookup: AbortController | undefined;
async function loadLiveThreads() {
  liveLookup?.abort();
  const missing = state.inboxCursor && state.user ? Object.keys(state.live).filter(id => !state.threads[id]) : [];
  if (!missing.length) {
    if (state.liveDetails !== "ready") set({ liveDetails: "ready" });
    return;
  }
  set({ liveDetails: "loading" });
  const request = new AbortController();
  liveLookup = request;
  const source = rest();
  try {
    for (let i = 0; i < missing.length; i += 100) {
      const ids = missing.slice(i, i + 100).filter(id => state.live[id] && !state.threads[id]);
      if (!ids.length) continue;
      const { threads } = await api.lookupThreads(ids, request.signal);
      if (request.signal.aborted || source.session !== session) return;
      // A newer live list, a deletion or a real-time update wins.
      const found = threads.filter(t => ids.includes(t.id) && state.live[t.id] && !state.threads[t.id]);
      if (found.length) upsertThreads(found, source, true);
    }
    set({ liveDetails: "ready" });
  } catch {
    if (!request.signal.aborted && source.session === session) set({ liveDetails: "error" });
    // During rollouts or offline the normal pager still works. The
    // next live refresh will retry only the unresolved threads.
  } finally {
    if (liveLookup === request) liveLookup = undefined;
  }
}

let liveInFlight: Promise<void> | null = null;
let liveAgain = false;
let liveTimer: number | undefined;
const liveEvery = 30000;

export function refreshLive(): Promise<void> {
  if (liveInFlight) {
    liveAgain = true;
    return liveInFlight;
  }
  const started = session;
  liveInFlight = (async () => {
    try {
      const { sessions } = await api.liveSessions();
      if (started !== session) return;
      const live: Record<string, LiveSession> = {};
      for (const l of sessions ?? []) live[l.thread_id] = l;
      const same = Object.keys(live).length === Object.keys(state.live).length && Object.entries(live).every(([id, l]) => JSON.stringify(state.live[id]) === JSON.stringify(l));
      set({ ...(!same && { live }), liveCheckedAt: Date.now(), liveProblem: false });
      if (!same || !liveLookup) void loadLiveThreads();
    } catch (e) {
      // A server without the endpoint has no running sessions to show.
      if (started !== session) return;
      if (e instanceof APIError && e.status === 404) {
        liveLookup?.abort();
        set({ live: {}, liveCheckedAt: Date.now(), liveProblem: false, liveDetails: "ready" });
      } else {
        set({ liveProblem: true });
      }
    } finally {
      liveInFlight = null;
      if (liveAgain) {
        liveAgain = false;
        void refreshLive();
      }
    }
  })();
  return liveInFlight;
}

function scheduleLiveRefresh() {
  window.clearTimeout(liveTimer);
  liveTimer = window.setTimeout(() => void refreshLive(), 400);
}

/** Drops a session from the running list at once (it was just stopped). */
export function forgetLive(threadId: string) {
  if (!state.live[threadId]) return;
  set((s) => {
    const live = { ...s.live };
    delete live[threadId];
    return { live };
  });
}

/** Marks a thread's session as being stopped, until its agent answers. */
export function setStopping(threadId: string, on: boolean) {
  if (!!state.stopping[threadId] === on) return;
  set((s) => {
    const stopping = { ...s.stopping };
    if (on) stopping[threadId] = true;
    else delete stopping[threadId];
    return { stopping };
  });
}

if (typeof document !== "undefined") {
  window.setInterval(() => {
    if (source && wantConnection && document.visibilityState === "visible") void refreshLive();
  }, liveEvery);

  // A socket can sit open but dead after the phone sleeps; watch for silence.
  window.setInterval(() => {
    if (source && wantConnection && document.visibilityState === "visible" && Date.now() - lastEventAt > staleAfter) {
      scheduleReconnect(0);
    }
  }, 10000);

  // Reconnect eagerly when the app comes back to the foreground; browsers
  // silently drop EventSource connections while a PWA is backgrounded.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      hiddenSince = Date.now();
      return;
    }
    if (!wantConnection) return;
    const away = hiddenSince ? Date.now() - hiddenSince : 0;
    if (!source || away > 30000) {
      // Assume the socket died while we were away; a fresh one replays state.
      scheduleReconnect(0);
    } else {
      void loadInbox();
      void refreshLive();
      const openThread = currentThreadId();
      if (openThread) void refreshThread(openThread);
    }
  });
  window.addEventListener("online", () => {
    if (wantConnection && !source) scheduleReconnect(0);
  });
  window.addEventListener("offline", () => {
    if (wantConnection) scheduleReconnect(2000);
  });
  window.addEventListener("focus", () => {
    if (wantConnection && !source) connect();
  });
}

// Service worker messages (e.g. a notification tap) trigger refreshes.
if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (ev) => {
    const data = ev.data as { type?: string; version?: string } | undefined;
    if (data?.type === "installed" && typeof data.version === "string") {
      const tab = clientVersion();
      set({ readyVersion: tab && tab !== data.version ? data.version : "" });
    }
    if (data?.type === "refresh" && state.user) {
      void loadInbox();
      const openThread = currentThreadId();
      if (openThread) void refreshThread(openThread);
    }
  });
}
