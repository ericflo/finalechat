import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { Link, Sheet, Spinner } from "../components/Common";
import { IconActivity, IconAttach, IconBook, IconCheck, IconChevron, IconClose, IconRefresh, IconSelect, IconSearch } from "../components/Icons";
import { messagePath } from "../components/LinkedMessage";
import { PreviewReader } from "../components/ThreadPreview";
import { messageExcerpt } from "../lib/messageExcerpt";
import { QuestionCard } from "../components/QuestionCard";
import { TopBar } from "../components/TopBar";
import { relayAgent, threadRelay } from "../components/Relay";
import { highlightMatch } from "../components/highlightMatch";
import { useLiveActivity } from "../lib/activity";
import { busyFor, isWorking, matchesThread, needsUser, replySource, sessionProject, sessionStatus, threadSummary, threadTitle } from "../lib/inbox";
import { stripANSI } from "../lib/markdown";
import { historyEntryKey } from "../lib/router";
import { loadInbox, onMessageAdded, onMessageRemoved, refreshLive, restoreBoardThreads, toast, useStore } from "../lib/store";
import { compactTime, compareTimestamps, fullDateTime, sameDay, shortTime, useNow } from "../lib/time";
import type { Message, Thread } from "../lib/types";
import { usePreviewRevision, useRecentMessages } from "../lib/useRecentMessages";
import { useSearchPattern } from "../lib/useSearchPattern";
import "./board.css";

const capacity = 24;
// Preserve the arrangement when returning from a thread. Fresh visits
// get the current ranking. Never retain message bodies or thread titles.
const arrangements = new Map<string, { automatic: string[]; expanded: string | null }>();

function readSelection(key: string): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(raw)) return [...new Set(raw.filter(id => typeof id === "string" && /^[\w-]{1,80}$/.test(id)))].slice(0, capacity);
  } catch { /* Storage is optional. */ }
  return [];
}

export function Board() {
  const user = useStore(s => s.user);
  return user ? <SessionBoard key={user.id} storageKey={"fc.board." + user.id} /> : null;
}

// The server's unread badge can predate this visit. Track fresh agent
// output separately and only in memory. Jumping to it never marks it read.
function useWatchArrivals(visible: Thread[], expanded: string | null) {
  const [arrivals, setArrivals] = useState(() => new Map<string, { id: string; at: string; fresh: boolean }>());
  const added = useEffectEvent((m: Message) => {
    if (m.deleted || m.sender !== "agent" || !visible.some(t => t.id === m.thread_id)) return;
    setArrivals(previous => {
      const last = previous.get(m.thread_id);
      if (last && (last.id === m.id || compareTimestamps(last.at, m.created_at) > 0)) return previous;
      return new Map(previous).set(m.thread_id, { id: m.id, at: m.created_at, fresh: m.thread_id !== expanded });
    });
  });
  const clear = (id: string, message?: string) => setArrivals(previous => {
    const last = previous.get(id);
    if (!last?.fresh || (message && last.id !== message)) return previous;
    // Keep the identifier so a reconnect cannot re-light the row.
    return new Map(previous).set(id, { ...last, fresh: false });
  });
  useEffect(() => {
    const stopAdded = onMessageAdded(added);
    const stopRemoved = onMessageRemoved(clear);
    return () => { stopAdded(); stopRemoved(); };
  }, []);
  const changed = visible.filter(t => arrivals.get(t.id)?.fresh);
  const next = changed[0];
  const jump = () => {
    if (!next) return;
    const target = document.getElementById("watch-toggle-" + next.id);
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    clear(next.id);
  };
  return { changed, next, jump, clear, reset: () => setArrivals(new Map()) };
}

function SessionBoard({ storageKey }: { storageKey: string }) {
  const entry = storageKey + ":" + historyEntryKey();
  const [selection, setSelection] = useState(() => readSelection(storageKey));
  const [expanded, setExpanded] = useState(() => arrangements.get(entry)?.expanded ?? null);
  const [editing, setEditing] = useState(false);
  const [revision, setRevision] = usePreviewRevision();
  const [restore, setRestore] = useState<"ready" | "loading" | "failed">("ready");
  const now = useNow(15000);
  const threads = useStore(s => s.threads);
  const live = useStore(s => s.live);
  const loaded = useStore(s => s.inboxLoaded && !s.fromSnapshot);
  const problem = useStore(s => s.inboxProblem);
  const ready = useStore(s => s.liveCheckedAt !== null || s.liveProblem);

  // Fill missing saved choices once the inbox is available. Only identifiers
  // are kept on this device. A removed or archived thread leaves the board.
  useEffect(() => {
    if (!loaded || !selection.length) { setRestore("ready"); return; }
    const controller = new AbortController();
    setRestore("loading");
    void restoreBoardThreads(selection, controller.signal).then(() => {
      if (!controller.signal.aborted) setRestore("ready");
    }).catch(() => { if (!controller.signal.aborted) setRestore("failed"); });
    return () => controller.abort();
  }, [loaded, selection, revision]);

  const ranked = useMemo(() => {
    const score = (t: Thread) => needsUser(t, now, live) ? 0 : isWorking(t, now) ? 1 :
      live[t.id] ? 2 : t.starred ? 3 : t.unread_count ? 4 : 5;
    return Object.values(threads).filter(t => !t.archived_at).sort((a, b) =>
      score(a) - score(b) || compareTimestamps(b.last_activity_at, a.last_activity_at) || a.id.localeCompare(b.id));
  }, [threads, live, now]);
  const suggested = ranked.slice(0, capacity).map(t => t.id);
  const [automatic, setAutomatic] = useState<string[]>(() => arrangements.get(entry)?.automatic ?? []);
  useEffect(() => {
    arrangements.set(entry, { automatic, expanded });
    if (arrangements.size > 10) arrangements.delete(arrangements.keys().next().value!);
  }, [automatic, expanded, entry]);
  // The order is a reading aid. Offer to bring in other sessions rather
  // than moving a row as the reader reaches for it.
  useEffect(() => {
    if (!selection.length && loaded && ready && ranked.length && !automatic.some(id => threads[id] && !threads[id].archived_at)) {
      setAutomatic(ranked.slice(0, capacity).map(t => t.id));
    }
  }, [automatic, ranked, threads, loaded, ready, selection]);
  const ids = selection.length ? selection : automatic.length ? automatic : suggested;
  const visible = ids.flatMap(id => threads[id]?.id === id && !threads[id].archived_at ? [threads[id]] : []);
  const arrivals = useWatchArrivals(visible, expanded);
  const outside = suggested.filter(id => !ids.includes(id)).length;
  const choose = (next: string[]) => {
    arrivals.reset();
    setSelection(next);
    setExpanded(null);
    setAutomatic([]);
    setEditing(false);
    try {
      if (next.length) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
    } catch { toast("This watchlist will only last until you leave the page."); }
  };
  const refresh = () => {
    void loadInbox();
    void refreshLive();
    setRevision(n => n + 1);
  };
  const waiting = visible.filter(t => needsUser(t, now, live)).length;
  const working = visible.filter(t => isWorking(t, now) && !needsUser(t, now, live)).length;
  const stats = [waiting && `${waiting} ${waiting === 1 ? "needs" : "need"} you`, working && `${working} working`].filter(Boolean);
  return (
    <div className="page board">
      <TopBar title="Watchlist" backTo="/" subtitle={stats.join(" · ") || (selection.length ? "Your threads" : "Suggested threads")} right={
        <>
          {arrivals.next && (
            <button type="button" className="watch-arrivals" onClick={arrivals.jump}
              aria-label={`Updates in ${arrivals.changed.length} ${arrivals.changed.length === 1 ? "thread" : "threads"}. Jump to ${threadTitle(arrivals.next)}`}
              title={`Jump to ${threadTitle(arrivals.next)} without marking read`}>
              {arrivals.changed.length} new
            </button>
          )}
          <button type="button" className="icon-btn" aria-label="Refresh watchlist" title="Refresh watchlist" onClick={refresh}><IconRefresh /></button>
          <button type="button" className="btn small primary watch-choose" aria-label="Choose threads" aria-haspopup="dialog" onClick={() => setEditing(true)}>
            <IconSelect aria-hidden /><span>Choose<span> threads</span></span>
          </button>
        </>
      } />
      <main className="board-body">
        <div className="board-caption">
          {!selection.length && !!outside && (
            <button type="button" onClick={() => setAutomatic(suggested)}>Show {outside} new</button>
          )}
          {selection.length > visible.length && restore === "ready" && loaded && (
            <button type="button" onClick={() => setEditing(true)}>Some threads are unavailable</button>
          )}
          {restore === "failed" && <button type="button" onClick={() => setRevision(n => n + 1)}>Retry missing threads</button>}
        </div>
        {!!visible.length && (
          <div className="watch-list">
            <div className="watch-columns" aria-hidden>
              <span>Session</span><span>Thread</span><span>Project</span><span>Latest update</span>
            </div>
            {visible.map(t => (
              <WatchRow key={t.id} thread={t} revision={revision} now={now} expanded={expanded === t.id}
                fresh={arrivals.changed.includes(t)} toggle={() => {
                  arrivals.clear(t.id);
                  setExpanded(expanded === t.id ? null : t.id);
                }} />
            ))}
          </div>
        )}
        {!visible.length && (
          <div className="empty">
            {(!loaded && !problem) || restore === "loading" ? <Spinner /> : (
              <>
                <div className="glyph"><IconActivity /></div>
                <h2>{problem ? "Can’t load threads" : "No threads to watch"}</h2>
                {ranked.length > 0 ? <button type="button" className="btn" onClick={() => choose([])}>Use suggested threads</button>
                  : <Link className="btn" href="/">Back to inbox</Link>}
              </>
            )}
          </div>
        )}
      </main>
      {editing && <Chooser threads={ranked} current={selection.length ? visible.map(t => t.id) : []} onClose={() => setEditing(false)} onChoose={choose} />}
    </div>
  );
}

function WatchRow({ thread: t, revision, now, expanded, fresh, toggle }: {
  thread: Thread; revision: number; now: number; expanded: boolean; fresh: boolean; toggle: () => void;
}) {
  const live = useStore(s => s.live);
  // A new question must not replace one the reader is answering.
  const [held, setHeld] = useState<string>();
  const pending = useStore(s => (expanded && held ? s.pending.find(q => q.id === held && q.thread_id === t.id) : null)
    ?? s.pending.find(q => q.thread_id === t.id));
  useEffect(() => { setHeld(expanded ? pending?.id : undefined); }, [expanded, pending?.id]);
  const activity = useLiveActivity(t.activity);
  const needs = needsUser(t, now, live);
  const relay = threadRelay(t);
  const status = needs || activity || live[t.id] ? sessionStatus(needs, activity, relay) : null;
  const agent = relay ? relayAgent(relay) : t.agent;
  const title = threadTitle(t);
  const path = "/t/" + encodeURIComponent(t.id) + "?from=board";
  const link = pending ? path + "&q=" + encodeURIComponent(pending.id) : path;
  const project = sessionProject(t)?.name || (status ? agent : "");
  const summary = threadSummary(t);
  // A late status expiry must not hide a newer message at the jump target.
  const showingActivity = activity && (!t.preview || compareTimestamps(activity.at, t.last_activity_at) >= 0);
  const update = pending?.prompt || (showingActivity && activity.text) || t.preview || summary || "No messages yet";
  const answering = expanded && !!pending;
  const action = expanded ? "Collapse " : pending ? "Answer in " : "Preview ";
  const when = pending?.created_at || (showingActivity && activity.since) || t.last_activity_at;
  return (
    <article className="watch-row" data-fresh={fresh || undefined} aria-label={title} data-status={status ?? undefined} data-scroll-anchor={path}>
      <div className="watch-main">
        <Link href={link} className="watch-link">
          <span className="watch-status">{!answering && status ? status : <bdi>{agent}</bdi>}</span>
          <span className="watch-title">
            <strong dir="auto">{title}</strong>
            {t.unread_count > 0 && <span className="unread-count" aria-label={t.unread_count + " unread"}>{t.unread_count}</span>}
          </span>
          <span className="watch-project" dir="auto">{project}</span>
          <span className="watch-update" dir="auto">{stripANSI(answering ? summary : update)}</span>
          <time dateTime={when} title={fullDateTime(when)}>
            {showingActivity && !pending ? busyFor(when, now) : compactTime(when, now)}
          </time>
        </Link>
        <button type="button" className="watch-toggle" id={"watch-toggle-" + t.id} aria-expanded={expanded}
          aria-controls={expanded ? "watch-" + t.id : undefined}
          aria-label={action + title}
          title={expanded ? "Collapse" : pending ? "Answer here" : "Preview without marking read"} onClick={toggle}>
          {pending && !expanded ? <span>Answer</span> : <IconChevron aria-hidden />}
        </button>
      </div>
      {expanded && (
        <div id={"watch-" + t.id} className="watch-preview">
          {pending && <QuestionCard key={pending.id} q={pending} />}
          {!pending && summary && summary !== update && <p dir="auto">{summary}</p>}
          <RecentMessages thread={t} now={now} revision={revision} />
        </div>
      )}
    </article>
  );
}

// The folded list runs entirely on inbox updates. A preview owns a single
// small request and live subscription, released as soon as it closes.
function RecentMessages({ thread, now, revision }: {
  thread: Thread; now: number; revision: number;
}) {
  const { messages, state, retry } = useRecentMessages(thread.id, { revision });
  const [reading, read] = useState<{ id: string; initial: Message[] }>();
  return (
    <div className="board-lines" data-scroll-pending={state === "loading" ? "" : undefined}>
      {messages.map(m => <MessageLine key={m.id} m={m} now={now}
        open={() => read({ id: m.id, initial: messages })} />)}
      {reading && <PreviewReader thread={thread} initial={reading.initial} live={messages} id={reading.id}
        source="board" select={id => read({ ...reading, id })} close={() => read(undefined)} />}
      {!messages.length && state === "loading" && <span role="status"><Spinner /></span>}
      {!messages.length && state === "ready" && <p>No messages yet</p>}
      {state === "failed" && <button type="button" className="board-retry" onClick={retry}>
        <IconRefresh aria-hidden /> Couldn’t refresh messages. Retry
      </button>}
    </div>
  );
}

function MessageLine({ m, now, open }: { m: Message; now: number; open: () => void }) {
  const href = messagePath(m.thread_id, m.id) + "&from=board";
  const who = m.sender === "user" ? replySource(m.origin) : m.sender === "system" ? "System" : "Agent";
  const files = m.attachments ?? [];
  const body = useMemo(() => messageExcerpt(m), [m]);
  const time = sameDay(m.created_at, new Date(now).toISOString()) ? shortTime(m.created_at) : compactTime(m.created_at, now);
  const detail = files.length > 0 || body !== m.body || body.includes("\n") || body.length > 56;
  return (
    <div className="watch-message">
      <Link className="board-line" href={href} data-scroll-anchor={href} data-sender={m.sender}
        aria-keyshortcuts="Space" onKeyDown={(e: React.KeyboardEvent<HTMLAnchorElement>) => {
          if (e.key !== " " || e.shiftKey || e.metaKey || e.altKey || e.ctrlKey) return;
          e.preventDefault();
          if (!e.repeat) open();
        }}>
        <time title={fullDateTime(m.created_at)}>{time}</time>
        <span><strong>{who}</strong> <bdi>{body}</bdi>
          {files.length > 0 && <small><IconAttach aria-hidden /> {files.length > 1 ? files.length + " files" : m.body.trim() ? files[0]?.filename : null}</small>}
        </span>
      </Link>
      {detail && <button type="button" className="watch-read" aria-haspopup="dialog" title="Read full message without marking read"
        aria-label={`Read full message from ${who} at ${time}`} onClick={open}>
        <IconBook aria-hidden />
      </button>}
    </div>
  );
}

function Chooser({ threads, current, onClose, onChoose }: {
  threads: Thread[]; current: string[]; onClose: () => void; onChoose: (ids: string[]) => void;
}) {
  const [selected, setSelected] = useState(current);
  const [query, setQuery] = useState("");
  const pattern = useSearchPattern(query.trim());
  const results = threads.filter(t => !pattern || matchesThread(t, pattern));
  return (
    <Sheet label="Choose threads" onClose={onClose} className="board-chooser" fitKeyboard>
      <header>
        <h2>Choose threads</h2>
        <button type="button" className="icon-btn" aria-label="Close thread picker" onClick={onClose}><IconClose /></button>
      </header>
      <div className="search">
        <IconSearch aria-hidden />
        <input type="search" aria-label="Filter available threads" placeholder="Filter by thread, project or agent"
          value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      <div className="board-picker-count">
        <span role="status">{selected.length} of {capacity} selected</span>
        <button type="button" onClick={() => setSelected([])} disabled={!selected.length}>Clear</button>
      </div>
      <div className="board-choices">
        {results.map(t => {
          const active = selected.includes(t.id);
          return (
            <button key={t.id} type="button" aria-pressed={active} disabled={!active && selected.length === capacity}
              onClick={() => setSelected(active ? selected.filter(id => id !== t.id) : [...selected, t.id])}>
              <span className="board-check">{active && <IconCheck aria-hidden />}</span>
              <span>
                <strong dir="auto">{highlightMatch(threadTitle(t), pattern, { before: 32 })}</strong>
                <small dir="auto">{highlightMatch([t.agent, sessionProject(t)?.name, threadSummary(t) || t.preview].filter(Boolean).join(" · "), pattern, { before: 30 })}</small>
              </span>
            </button>
          );
        })}
        {!results.length && <p>No matching threads in this inbox.</p>}
      </div>
      <footer>
        <button type="button" className="btn ghost" onClick={() => onChoose([])}>Use suggested</button>
        <button type="button" className="btn primary" onClick={() => onChoose(selected)} disabled={!selected.length}>Save watchlist</button>
      </footer>
    </Sheet>
  );
}
