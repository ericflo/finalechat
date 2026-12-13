import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Sheet, Spinner } from "../components/Common";
import { IconAttach, IconCheck, IconChevron, IconClock, IconClose, IconGrid, IconQuestion, IconRefresh, IconSearch } from "../components/Icons";
import { TopBar } from "../components/TopBar";
import { threadRelay } from "../components/Relay";
import { highlightMatch } from "../components/highlightMatch";
import { useLiveActivity } from "../lib/activity";
import { busyFor, isWorking, matchesThread, needsUser, replySource, sessionProject, sessionStatus, threadSummary, threadTitle } from "../lib/inbox";
import { stripANSI } from "../lib/markdown";
import { historyEntryKey } from "../lib/router";
import { restoreBoardThreads, toast, useStore } from "../lib/store";
import { compactTime, compareTimestamps, fullDateTime, sameDay, shortTime, useNow } from "../lib/time";
import type { Message, Thread } from "../lib/types";
import { useBoardMessages } from "../lib/useBoardMessages";
import { useSearchPattern } from "../lib/useSearchPattern";
import "./board.css";

const capacity = 6;
// Preserve the arrangement when returning from a thread. Fresh visits
// get the current ranking. Never retain message bodies or thread titles.
const arrangements = new Map<string, string[]>();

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

function SessionBoard({ storageKey }: { storageKey: string }) {
  const [selection, setSelection] = useState(() => readSelection(storageKey));
  const [editing, setEditing] = useState(false);
  const [revision, setRevision] = useState(0);
  const [restore, setRestore] = useState<"ready" | "loading" | "failed">("ready");
  const now = useNow(15000);
  const threads = useStore(s => s.threads);
  const live = useStore(s => s.live);
  const connected = useStore(s => s.connection === "online");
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

  useEffect(() => {
    const resume = () => { if (!document.hidden) setRevision(n => n + 1); };
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, []);
  const wasOnline = useRef(connected);
  useEffect(() => {
    if (connected && !wasOnline.current) setRevision(n => n + 1);
    wasOnline.current = connected;
  }, [connected]);

  const ranked = useMemo(() => {
    const score = (t: Thread) => needsUser(t, now, live) ? 0 : isWorking(t, now) ? 1 :
      live[t.id] ? 2 : t.starred ? 3 : t.unread_count ? 4 : 5;
    return Object.values(threads).filter(t => !t.archived_at).sort((a, b) =>
      score(a) - score(b) || compareTimestamps(b.last_activity_at, a.last_activity_at) || a.id.localeCompare(b.id));
  }, [threads, live, now]);
  const suggested = ranked.slice(0, capacity).map(t => t.id);
  const entry = storageKey + ":" + historyEntryKey();
  const [automatic, setAutomatic] = useState<string[]>(() => arrangements.get(entry) ?? []);
  useEffect(() => {
    arrangements.set(entry, automatic);
    if (arrangements.size > 10) arrangements.delete(arrangements.keys().next().value!);
  }, [automatic, entry]);
  // The order is a reading aid. Offer to bring in other sessions rather
  // than swapping a tile out as the reader reaches for it.
  useEffect(() => {
    if (!selection.length && loaded && ready && ranked.length && !automatic.some(id => threads[id] && !threads[id].archived_at)) {
      setAutomatic(ranked.slice(0, capacity).map(t => t.id));
    }
  }, [automatic, ranked, threads, loaded, ready, selection]);
  const ids = selection.length ? selection : automatic.length ? automatic : suggested;
  const visible = ids.flatMap(id => threads[id]?.id === id && !threads[id].archived_at ? [threads[id]] : []);
  const outside = suggested.filter(id => !ids.includes(id)).length;
  const choose = (next: string[]) => {
    setSelection(next);
    setAutomatic([]);
    setEditing(false);
    try {
      if (next.length) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
    } catch { toast("This board will only last until you leave the page."); }
  };
  return (
    <div className="page board">
      <TopBar title="Live board" backTo="/" subtitle={selection.length ? "Your threads" : "Suggested threads"} right={
        <>
          <button type="button" className="icon-btn" aria-label="Refresh board" title="Refresh board" onClick={() => setRevision(n => n + 1)}><IconRefresh /></button>
          <button type="button" className="btn small primary" aria-haspopup="dialog" onClick={() => setEditing(true)}><IconGrid aria-hidden /> Choose threads</button>
        </>
      } />
      <main className="board-body">
        <div className="board-caption">
          <span>Messages stay unread until you open a thread.</span>
          {!selection.length && !!outside && (
            <button type="button" onClick={() => setAutomatic(suggested)}>Show {outside} new</button>
          )}
          {selection.length > visible.length && restore === "ready" && loaded && (
            <button type="button" onClick={() => setEditing(true)}>Some threads are unavailable</button>
          )}
          {restore === "failed" && <button type="button" onClick={() => setRevision(n => n + 1)}>Retry missing threads</button>}
        </div>
        <div className="board-grid">
          {visible.map(t => <Tile key={t.id} thread={t} revision={revision} now={now} />)}
        </div>
        {!visible.length && (
          <div className="empty">
            {(!loaded && !problem) || restore === "loading" ? <Spinner /> : (
              <>
                <div className="glyph"><IconGrid /></div>
                <h2>{problem ? "Can’t load threads" : "No threads on this board"}</h2>
                {ranked.length > 0 ? <button type="button" className="btn" onClick={() => choose([])}>Use suggested threads</button>
                  : <Link className="btn" href="/">Back to inbox</Link>}
              </>
            )}
          </div>
        )}
      </main>
      {editing && <Chooser threads={ranked} current={visible.map(t => t.id)} onClose={() => setEditing(false)} onChoose={choose} />}
    </div>
  );
}

function Tile({ thread: t, revision, now }: { thread: Thread; revision: number; now: number }) {
  const live = useStore(s => s.live);
  const pending = useStore(s => s.pending.find(q => q.thread_id === t.id));
  const { messages, state, retry } = useBoardMessages(t.id, revision);
  const activity = useLiveActivity(t.activity);
  const needs = needsUser(t, now, live);
  const status = needs || activity || live[t.id] ? sessionStatus(needs, activity, threadRelay(t)) : "Recent";
  const project = sessionProject(t)?.name;
  const path = "/t/" + encodeURIComponent(t.id) + "?from=board";
  const title = threadTitle(t);
  const summary = threadSummary(t);
  return (
    <article className="board-tile" aria-label={title} data-status={status}>
      <Link href={path} className="board-head" data-scroll-anchor={path}>
        <span className="board-title">
          <strong dir="auto">{title}</strong>
          {t.unread_count > 0 && <span className="unread-count" aria-label={t.unread_count + " unread"}>{t.unread_count}</span>}
          <IconChevron aria-hidden />
        </span>
        <span className="board-info">
          <span className="board-status">{status}</span>
          <span>{[t.agent !== title && t.agent, project].filter(Boolean).join(" · ")}</span>
          <time title={fullDateTime(t.last_activity_at)}>{compactTime(t.last_activity_at, now)}</time>
        </span>
      </Link>
      <div className="board-lines">
        {messages.map(m => <MessageLine key={m.id} m={m} path={path} now={now} />)}
        {!messages.length && (state === "loading" ? <span role="status"><Spinner /></span> :
          <p dir="auto">{summary || t.preview || "No messages yet"}</p>)}
        {state === "failed" && <button type="button" className="board-retry" onClick={retry}>
          <IconRefresh aria-hidden /> Couldn’t refresh messages. Retry
        </button>}
      </div>
      {needs ? (
        <Link className="board-foot decision" href={pending ? path + "&q=" + encodeURIComponent(pending.id) : path}>
          <IconQuestion aria-hidden /><bdi>{pending?.prompt || (t.pending_questions ? "View questions" : "Open waiting session")}</bdi><IconChevron aria-hidden />
        </Link>
      ) : activity ? (
        <div className="board-foot activity">
          {activity.kind === "waiting" ? <IconClock aria-hidden /> : <span className="live-dot" />}
          <bdi>{activity.text}</bdi><time>{busyFor(activity.since, now)}</time>
        </div>
      ) : summary && messages.length > 0 && summary !== messages.at(-1)?.body ? (
        <div className="board-foot summary" title={summary}><bdi>{summary}</bdi></div>
      ) : null}
    </article>
  );
}

function MessageLine({ m, path, now }: { m: Message; path: string; now: number }) {
  const who = m.sender === "user" ? replySource(m.origin) : m.sender === "system" ? "System" : "Agent";
  const files = m.attachments ?? [];
  const body = stripANSI(m.body.slice(0, 600)).replace(/^(?:#{1,6}\s+|\*\*)|\*\*/g, "").trim();
  return (
    <Link className="board-line" href={path + "&m=" + encodeURIComponent(m.id)} data-sender={m.sender}>
      <time title={fullDateTime(m.created_at)}>{sameDay(m.created_at, new Date(now).toISOString()) ? shortTime(m.created_at) : compactTime(m.created_at, now)}</time>
      <span><strong>{who}</strong> <bdi>{body}</bdi>
        {files.length > 0 && <small><IconAttach aria-hidden /> {files.length > 1 ? files.length + " files" : files[0]?.filename}</small>}
      </span>
    </Link>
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
        <button type="button" className="btn primary" onClick={() => onChoose(selected)} disabled={!selected.length}>Save board</button>
      </footer>
    </Sheet>
  );
}
