import { ActiveComposer, type ComposerHandle } from "./ActiveComposer";
import { createPortal, flushSync } from "react-dom";
import { useThreadRowFocus } from "./ThreadEntry";
import { ThreadRowActions } from "./ThreadRowActions";
import "./sidebar-actions.css";
import { messageExcerpt } from "../lib/messageExcerpt";
import { setInboxDensity, useInboxDensity } from "../lib/appearance";
import { lastReadingEntry, previousThread, readingPosition } from "../lib/threadPlace";
import { useWideLayout } from "../lib/useWideLayout";
import { useSearchPattern } from "../lib/useSearchPattern";
import { createRef, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMessageSearch } from "../lib/useMessageSearch";
import { MessageFilterBar } from "./MessageResults";
import { SidebarMessages } from "./SidebarMessages";
import { ThreadStar } from "./ThreadStar";
import { SidebarDivider } from "./SidebarDivider";
import { PinnedPreview } from "./PinnedPreview";
import { ProjectFilter } from "./ProjectFilter";
import { ThreadPreview } from "./ThreadPreview";
import { ShortcutButton } from "./ShortcutGuide";
import { SessionLabel, SessionMatch } from "./SessionMatch";
import { highlightMatch } from "./highlightMatch";
import { byAttentionThenActivity, heldOrder, inView, matchesThread, needsUser, projectGroups, replySource, rowState, sessionHints, sessionMatch, sessionProject, threadLabel, threadSummary, threadTitle, type OrderHold, type SessionHint } from "../lib/inbox";
import { searchThreads, toast, useDraftPreview, useStore } from "../lib/store";
import { compactTime, useNow } from "../lib/time";
import type { MessageFilters, Thread } from "../lib/types";
import { LiveProblem, useLiveStatus } from "./LiveInbox";
import { Link, Sheet } from "./Common";
import { IconArchive, IconChevron, IconClose, IconFolder, IconInbox, IconMore, IconPanel, IconRows, IconSearch, IconTerminal } from "./Icons";

const hiddenKey = "fc.thread-list-collapsed";
const tabletKey = "fc.tablet-thread-list";

function readPreference(key: string) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/** A quick switcher for the threads already in memory. It stays mounted
 * across thread routes, so switching doesn't reset its filter or scroll. */
export function ThreadLayout({ current, children }: {
  current: string;
  children: (showList: ReactNode) => ReactNode;
}) {
  const composer = useMemo(() => createRef<ComposerHandle>(), [current]);
  const wide = useWideLayout();
  const tablet = useWideLayout("tablet");
  // Narrower windows start with a full reading column. Rotating a tablet
  // must not overwrite the user's desktop width or visibility choice.
  const [collapsed, setCollapsed] = useState(() => readPreference(hiddenKey));
  const [tabletPinned, setTabletPinned] = useState(() => readPreference(tabletKey));
  const hidden = tablet ? !tabletPinned : collapsed;
  const [query, setQuery] = useState("");
  const [pin, setPin] = useState<string>();
  const [reader, setReader] = useState<HTMLDivElement | null>(null);
  const pinned = useStore(s => pin ? s.threads[pin] : undefined);
  useLayoutEffect(() => {
    if (pin && (!pinned || pinned.archived_at)) setPin(undefined);
  }, [pin, pinned]);
  const toggle = useRef<HTMLButtonElement>(null);
  const available = wide || tablet;
  const label = hidden ? "Show thread list" : "Hide thread list";
  const button = (
    <button
      ref={toggle}
      type="button"
      aria-label={label}
      title={label}
      aria-expanded={!hidden}
      className="icon-btn panel-toggle"
      onClick={() => {
        window.dispatchEvent(new Event("finalechat:chat-resize"));
        if (tablet) setTabletPinned(!tabletPinned);
        else setCollapsed(!collapsed);
        try {
          localStorage.setItem(tablet ? tabletKey : hiddenKey, (tablet ? tabletPinned : collapsed) ? "0" : "1");
        } catch { /* The in-memory choice still applies. */ }
        requestAnimationFrame(() => toggle.current?.focus({ preventScroll: true }));
      }}
    >
      <IconPanel aria-hidden="true" />
    </button>
  );
  const list = available && !hidden && (
    <nav className="thread-sidebar" aria-label="Thread list" data-tablet={tablet || undefined}>
      <div className="sidebar-head">
        <Link href="/" aria-label="Finalechat inbox">
          <img src="/icons/icon-192.png" width="28" height="28" alt="" /> Finalechat
        </Link>
        {button}
      </div>
      <RecentThreads current={current} query={query} onQuery={setQuery} pin={pin} onPin={setPin} />
      {pinned && <PinnedPreview key={pinned.id} thread={pinned} current={pinned.id === current} reader={reader}
        onClose={() => {
          setPin(undefined);
          const row = toggle.current?.closest("nav")?.querySelector<HTMLElement>(`[data-preview-thread="${CSS.escape(pinned.id)}"]`);
          (row ?? toggle.current)?.focus({ preventScroll: true });
          row?.scrollIntoView({ block: "nearest" });
        }} />}
      <div className="sidebar-footer">
        <Link href="/" className="sidebar-inbox"><IconInbox aria-hidden="true" /> Open inbox <IconChevron aria-hidden="true" /></Link>
        {!query && <DensityButton />}
        <ShortcutButton compact />
      </div>
      <SidebarDivider tablet={tablet} />
    </nav>
  );
  return (
    <ActiveComposer.Provider value={composer}>
      <div className="thread-layout">
        {list}
        {children(available && hidden ? button : null)}
        {wide && !hidden && <div className="pinned-reader" ref={setReader} />}
      </div>
    </ActiveComposer.Provider>
  );
}

function DensityButton() {
  const compact = useInboxDensity() === "Compact";
  return (
    <button type="button" className="icon-btn sidebar-density" aria-label="Compact inbox and sidebar" aria-pressed={compact}
      title={compact ? "Use detailed inbox and sidebar rows" : "Use compact inbox and sidebar rows"}
      onClick={e => {
        const list = e.currentTarget.closest("nav")?.querySelector<HTMLElement>(".sidebar-list");
        const top = list?.getBoundingClientRect().top ?? 0;
        const anchor = list?.scrollTop ? Array.from(list.querySelectorAll(".sidebar-row")).find(row =>
          row.getBoundingClientRect().bottom > top) : undefined;
        const before = anchor?.getBoundingClientRect().top;
        flushSync(() => {
          if (!setInboxDensity(compact ? "Detailed" : "Compact")) toast("Inbox rows changed for this tab only. Browser storage is unavailable.");
        });
        if (list && anchor && before !== undefined) list.scrollTop += anchor.getBoundingClientRect().top - before;
      }}>
      <IconRows compact={compact} aria-hidden />
    </button>
  );
}

export function ThreadSwitcher({ current, keyboard, onClose }: { current: string; keyboard: boolean; onClose: () => void }) {
  const [query, setQuery] = useState("");
  return (
    <Sheet className="thread-switcher" label="Switch threads" fitKeyboard onClose={onClose}>
      <div className="sheet-title">
        Switch threads
        <button type="button" className="icon-btn" aria-label="Close thread list" onClick={onClose}><IconClose /></button>
      </div>
      <RecentThreads current={current} query={query} onQuery={setQuery} onPick={onClose} keyboard={keyboard} />
      <Link href="/" className="sidebar-inbox" onClick={onClose}><IconInbox aria-hidden />Open inbox<IconChevron aria-hidden /></Link>
    </Sheet>
  );
}

/** Typing filters the loaded list immediately. Only an explicit search
 * asks the server, and paging continues both the active and archive cursors. */
function useOlderMatches(term: string) {
  const [page, setPage] = useState<Awaited<ReturnType<typeof searchThreads>>>();
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    setPage(undefined);
    setStatus("idle");
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [term]);

  const load = async () => {
    if (!term || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setStatus("loading");
    try {
      const result = await searchThreads(term, controller.signal, page);
      if (controller.signal.aborted) return;
      setPage(result);
      setStatus("idle");
    } catch {
      if (!controller.signal.aborted) setStatus("error");
    } finally {
      if (request.current === controller) request.current = null;
    }
  };
  return { page, status, load };
}

const noFilters: MessageFilters = {};

const filters = [
  ["all", "All", "All recent threads"],
  ["unread", "Unread", "Unread threads and pending questions"],
  ["working", "Working", "Agents working now"],
  ["live", "Active", "Threads with an active session"],
] as const;
type Filter = typeof filters[number][0];

function RecentThreads({ current, query, onQuery, onPick, keyboard, pin, onPin }: {
  pin?: string;
  onPin?: (id?: string) => void;
  keyboard?: boolean;
  current: string;
  query: string;
  onQuery: (value: string) => void;
  onPick?: () => void;
}) {
  const threads = useStore(s => s.threads);
  const live = useStore(s => s.live);
  const loaded = useStore(s => s.inboxLoaded);
  const older = useStore(s => s.olderThreadIds);
  const now = useNow(15000);
  const input = useRef<HTMLInputElement>(null);
  const [actions, setActions] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const actionThread = actions && threads[actions.id];
  useLayoutEffect(() => { setActions(null); }, [current]);
  const closeActions = () => setActions(null);
  const openActions = (id: string, anchor: HTMLElement) => {
    anchor.focus({ preventScroll: true });
    setActions({ id, anchor });
  };
  const list = useRef<HTMLDivElement>(null);
  const hold = useRef<OrderHold | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [project, setProject] = useState<string>();
  const [picker, setPicker] = useState<{ projects: ReturnType<typeof projectGroups>; keyboard: boolean }>();
  const restoreFilter = useRef(false);
  const hasProjects = useMemo(() => Object.values(threads).some(t => !t.archived_at && sessionProject(t)), [threads]);
  const finishPick = (name: string | undefined, keyboard: boolean) => {
    restoreFilter.current = keyboard;
    setProject(name);
    setPicker(undefined);
  };
  const pickProject = (e: React.MouseEvent) => {
    setPicker({ projects: projectGroups(Object.values(threads)), keyboard: e.detail === 0 });
  };
  const liveStatus = useLiveStatus(filter === "live");
  const term = query.trim();
  const pattern = useSearchPattern(term);
  // Opt in for each phrase. Editing or clearing the field returns to local
  // filtering and cancels any pending search, including older result pages.
  const [senders, setSenders] = useState<MessageFilters | null>(null);
  const changeQuery = (value: string) => {
    setSenders(null);
    onQuery(value);
  };
  const messages = useMessageSearch(senders ? term : "", senders ?? noFilters);
  const canSearch = !project && term.length > 0 && Array.from(term).length <= 200;
  const { page, status, load } = useOlderMatches(term);
  const more = !page || !!(page.active || page.archived);
  const latest = useMemo(() => Object.values(threads)
    .filter(t => {
      if (!project && page?.ids.has(t.id)) return true;
      if (t.archived_at && (project || t.id !== current)) return false;
      if (project && sessionProject(t)?.name.toLowerCase() !== project.toLowerCase()) return false;
      return !pattern || matchesThread(t, pattern);
    })
    .sort((a, b) => byAttentionThenActivity(a, b, now, live))
    .map(t => t.id), [threads, current, pattern, page, now, live, project]);
  const order = heldOrder(hold.current, JSON.stringify([project, term]), latest, Date.now(), older);
  useLayoutEffect(() => { hold.current = order; });
  const touch = () => { if (hold.current) hold.current.touchedAt = Date.now(); };
  // Lift the previous thread out of its group only in the unfiltered
  // switcher. A live sidebar must not reorder every time a row is opened.
  const visit = onPick && !project && !term && filter === "all" ? previousThread(current) : undefined;
  const candidate = visit && threads[visit.thread];
  const previous = candidate?.archived_at ? undefined : candidate;
  const waiting: Thread[] = [];
  const starred: Thread[] = [];
  const recent: Thread[] = [];
  const archived: Thread[] = [];
  // Count before filtering so the other tabs stay useful. Text search
  // narrows every count, including older results the user requested.
  const counts = { all: order.ids.length, unread: 0, working: 0, live: 0 };
  for (const id of order.ids) {
    const thread = threads[id]!;
    if (inView(thread, "unread", now, live)) counts.unread++;
    if (inView(thread, "working", now, live)) counts.working++;
    if (inView(thread, "live", now, live)) counts.live++;
    if (filter !== "all" && !inView(thread, filter, now, live)) continue;
    if (previous === thread) continue;
    if (thread.archived_at) archived.push(thread);
    else if (needsUser(thread, now, live)) waiting.push(thread);
    else if (thread.starred) starred.push(thread);
    else recent.push(thread);
  }

  const hints = sessionHints([...waiting, ...starred, ...recent, ...archived, ...(previous ? [previous] : [])]);
  const firstResult = () => list.current?.querySelector<HTMLElement>("a, button:enabled:not(.sidebar-more)")?.focus();
  const shown = counts[filter];
  const inSheet = !!onPick;
  const compact = useInboxDensity() === "Compact" && !inSheet && !term;
  // Measure the full list once, before filtering. Short lists stay near
  // the thumb and typing does not move the search box. CSS still handles
  // a smaller viewport when the keyboard opens or the screen rotates.
  useLayoutEffect(() => {
    const box = list.current;
    if (!inSheet || !box || !loaded) return;
    // Keep the height on the sheet while the project chooser replaces the list.
    box.parentElement?.style.setProperty("--switch-height", Math.max(220, box.scrollHeight) + "px");
  }, [inSheet, loaded]);

  // Start a new filter at the top, but keep that list in place as the
  // reader opens its results. scrollIntoView would move the transcript too.
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
    if (restoreFilter.current) {
      restoreFilter.current = false;
      input.current?.focus({ preventScroll: true });
    }
  }, [term, filter, senders, project, picker]);
  useLayoutEffect(() => {
    const box = list.current;
    if (!box || term || inSheet || filter !== "all") return;
    const row = box.querySelector("[aria-current]");
    if (!row) return;
    const bounds = box.getBoundingClientRect();
    const item = row.getBoundingClientRect();
    if (item.top < bounds.top || item.bottom > bounds.bottom) box.scrollTop += item.top - bounds.top - bounds.height / 3;
  }, [current, term, loaded, inSheet, filter]);

  if (picker) return <ProjectFilter projects={picker.projects} autoFocus={picker.keyboard}
    onCancel={() => finishPick(project, picker.keyboard)} onPick={finishPick} />;

  const rows = (title: string, group: Thread[]) => group.length > 0 && (
    <>
      <h2>{title} <span>{group.length}</span></h2>
      {group.map(thread => (
        <SidebarRow hint={hints.get(thread.id)} onPick={onPick} onActions={inSheet ? undefined : openActions} key={thread.id} thread={thread} pattern={pattern} current={current === thread.id} now={now} state={rowState(thread, now, live)} />
      ))}
    </>
  );
  return (
    <>
      <div className="search">
        {project ? (
          <button type="button" className="selected-project" onClick={pickProject}
            aria-label={`Change project from ${project}`} title={`Change project from ${project}`}>
            <IconFolder aria-hidden /><bdi>{project}</bdi>
          </button>
        ) : <IconSearch aria-hidden="true" />}
        <input
          type="search"
          ref={input}
          data-sheet-focus={keyboard ? "" : undefined}
          aria-label="Filter threads"
          placeholder={project ? "Filter…" : "Filter threads"}
          aria-keyshortcuts={project ? undefined : "Shift+Enter"}
          enterKeyHint={senders ? "next" : shown === 1 ? "go" : "search"}
          autoComplete="off"
          value={query}
          onChange={e => changeQuery(e.target.value)}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
            if (e.key === "Escape" && (query || project || filter !== "all")) {
              e.stopPropagation();
              e.preventDefault();
              if (senders) setSenders(null);
              else if (query) changeQuery("");
              else if (project) setProject(undefined);
              else setFilter("all");
            }
            if (e.key === "Enter" && (senders || (e.shiftKey && canSearch))) {
              e.preventDefault();
              if (senders) firstResult();
              else setSenders(noFilters);
              return;
            }
            if (e.key === "Enter" && !term && previous) {
              e.preventDefault();
              list.current?.querySelector<HTMLAnchorElement>("a.sidebar-row")?.click();
            }
            if (e.key === "Enter" && term && status !== "loading") {
              e.preventDefault();
              if (shown === 1) list.current?.querySelector("a")?.click();
              else if (!project && more && filter === "all") void load();
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              firstResult();
            }
          }}
        />
        {query ? (
          <button type="button" aria-label="Clear thread filter" onClick={() => { changeQuery(""); input.current?.focus(); }}><IconClose /></button>
        ) : project ? (
          <button type="button" aria-label="Clear project filter" title="Clear project filter" onClick={e => finishPick(undefined, e.detail === 0)}><IconClose /></button>
        ) : hasProjects && (
          <button type="button" className="project-toggle" title="Filter by project" aria-label="Filter by project" onClick={pickProject}>
            <IconFolder aria-hidden />
          </button>
        )}
      </div>
      {canSearch && (
        <div className="switch-scopes" role="group" aria-label="Search in">
          <button type="button" aria-pressed={!senders} onClick={() => setSenders(null)}>
            Threads <span>{counts.all}</span>
          </button>
          <button type="button" aria-pressed={!!senders} title="Search messages and filenames in all threads (Shift+Enter)"
            aria-label="Search messages and filenames" onClick={() => setSenders(senders ?? noFilters)}>
            Messages {senders && !messages.busy && !messages.error && <span>{messages.result.messages.length}{messages.result.next && "+"}</span>}
          </button>
        </div>
      )}
      {senders ? (
        <div className="switch-senders"><MessageFilterBar filters={senders} onChange={setSenders} /></div>
      ) : <div className="switch-filters" role="group" aria-label="Show threads">
        {filters.map(([key, label, description], index) => (
          <button type="button" key={key} aria-pressed={filter === key}
            title={description} onClick={() => setFilter(key)} onKeyDown={e => {
              if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                firstResult();
              } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                const next = (index + filters.length + (e.key === "ArrowLeft" ? -1 : 1)) % filters.length;
                setFilter(filters[next]![0]);
                e.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
              }
            }}>
            {label}{key !== "all" && <span>{counts[key] > 99 ? "99+" : counts[key]}</span>}
          </button>
        ))}
      </div>}
      <div ref={list} className="sidebar-list" data-compact={compact || undefined} onPointerEnter={touch} onPointerDown={touch} onFocus={touch} onScroll={touch} onKeyDown={e => {
        if (onPin && e.key === " " && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.target instanceof HTMLAnchorElement) {
          const id = e.target.dataset.previewThread;
          if (!id || threads[id]?.archived_at) return;
          e.preventDefault();
          if (!e.repeat) onPin(id === pin ? undefined : id);
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          input.current?.focus();
          return;
        }
        if (e.altKey || e.ctrlKey || e.metaKey || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
        e.preventDefault();
        const links = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("a, button:enabled:not(.sidebar-more)"));
        const at = links.indexOf(e.target as HTMLElement);
        if (at === 0 && e.key === "ArrowUp") input.current?.focus();
        else links[at + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
      }}>
        {senders ? (
          <SidebarMessages search={messages} term={term} pattern={pattern} now={now} files={!!senders.with_files} onPick={onPick} />
        ) : <>
          {(liveStatus === "unavailable" || liveStatus === "partial") &&
            <LiveProblem partial={liveStatus === "partial"} hasRows={!!shown} />}
          {previous && visit && <>
            <h2>Previous thread {keyboard && <kbd aria-hidden>Enter ↵</kbd>}</h2>
            <SidebarRow hint={hints.get(previous.id)} thread={previous} current={false} pattern={null} now={now} state={rowState(previous, now, live)}
              onPick={onPick} resume={visit.entry} />
          </>}
          {rows("Needs you", waiting)}
          {rows("Starred", starred)}
          {rows(term ? "Filtered threads" : "Recent", recent)}
          {rows("Archived", archived)}
          {filter !== "all" && !shown && (liveStatus === "ready" || liveStatus === "loading") &&
            <div className="older-matches">
              <p role="status">{!loaded || liveStatus === "loading" ? "Checking threads…" : term ? "No matches in this view"
                : filter === "unread" ? "No unread threads" : filter === "working" ? "No agents working" : "No active sessions"}</p>
              <button type="button" onClick={() => { setFilter("all"); input.current?.focus(); }}>
                {project ? "Show all in project" : term ? "Search all threads" : "Show all threads"}
              </button>
            </div>}
          {filter === "all" && !order.ids.length && !term && <p role="status">{loaded ? "No recent threads" : "Loading threads…"}</p>}
          {filter === "all" && term && project && !shown && <p role="status">No matching threads in this project</p>}
          {filter === "all" && term && !project && <div className={order.ids.length ? "older-matches" : "older-matches empty-filter"}>
            {!order.ids.length && <>
              <IconSearch aria-hidden />
              <strong>{page ? "No matching threads" : "No recent matches"}</strong>
            </>}
            {status === "error" && <p role="alert">Couldn’t search older threads.</p>}
            {more ? (
              <button type="button" onClick={load} disabled={status === "loading"}>
                <IconArchive aria-hidden />
                {status === "loading" ? "Searching…" : status === "error" ? "Retry search" : page ? "Load more matches" : "Search older & archived"}
              </button>
            ) : <p role="status">Searched inbox and archive</p>}
          </div>}
        </>}
      </div>
      {!inSheet && <ThreadPreview key={current} list={list} />}
      {actions && actionThread && createPortal(
        <ThreadRowActions thread={actionThread} anchor={actions.anchor} current={current === actionThread.id}
          pinned={pin === actionThread.id} onPin={!actionThread.archived_at ? onPin : undefined}
          onClose={closeActions} onOpen={closeActions} />, document.body,
      )}
    </>
  );
}

function SidebarRow({ hint, thread, current, state, now, onPick, onActions, pattern, resume }: {
  hint?: SessionHint;
  onActions?: (id: string, anchor: HTMLElement) => void;
  thread: Thread;
  current: boolean;
  state: ReturnType<typeof rowState>;
  now: number;
  onPick?: () => void;
  pattern: RegExp | null;
  resume?: string;
}) {
  const draft = useDraftPreview(thread.id);
  const active = useStore(s => !thread.archived_at && !s.liveProblem && !!s.live[thread.id]);
  const pending = useStore(s => s.pending.find(q => q.thread_id === thread.id));
  const urgent = state === "needs-you";
  // A sidebar pick can resume a quiet thread. New messages and questions
  // still take precedence. The switcher's explicit Resume has its own entry.
  const from = pending ? undefined : resume ?? (!onPick && !current && !urgent && !thread.unread_count
    ? lastReadingEntry(thread.id) : undefined);
  const key = from && readingPosition(from, thread.id)?.place[0]?.key;
  const reading = useStore(s => key?.startsWith("message-")
    ? s.messages[thread.id]?.find(m => m.id === key.slice("message-".length)) : undefined);
  const status = urgent ? pending?.prompt || thread.activity?.text : state === "working" && thread.activity?.text;
  const preview = status || thread.preview || threadSummary(thread) || thread.agent;
  const reply = thread.preview_sender === "user" && thread.preview ? replySource(thread.preview_origin) : null;
  const title = threadTitle(thread);
  const detail = pattern && !pattern.test(title) ? pattern : null;
  const excerpt = detail && [preview, threadSummary(thread), thread.preview, thread.agent, thread.external_id]
    .find(s => s && detail.test(s));
  const field = detail && !excerpt ? sessionMatch(thread, detail) : undefined;
  const hit = excerpt || field?.value;
  const path = `/t/${thread.id}${pending && urgent ? `?q=${pending.id}` : ""}`;
  const brief = state === "idle" && !draft && !reading && !pending;
  const single = brief && !onPick && !pattern && !thread.preview && !threadSummary(thread);
  const entry = useThreadRowFocus();
  const row = (
    <Link href={path} resumeFrom={from} onClick={onPick} className={`sidebar-row ${state}`} aria-current={current ? "page" : undefined}
      data-brief={brief || undefined}
      data-single={single || undefined}
      data-preview-thread={onPick ? undefined : thread.id} aria-keyshortcuts={onPick ? undefined : "Space Shift+Space ArrowRight"}
      aria-description={onPick ? undefined : "Hold or press Space to preview without marking read. Shift Space pins the preview. Right arrow opens actions."}
      onKeyDown={onActions && ((e: React.KeyboardEvent<HTMLElement>) => {
        if (e.key !== "ArrowRight" || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
        e.preventDefault();
        onActions(thread.id, e.currentTarget);
      })}
      onClickCapture={current && onPick && !pending ? (e: React.MouseEvent) => {
        if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) e.preventDefault();
      } : undefined}>
      <span className="sidebar-line">
        {thread.starred && <ThreadStar />}
        <strong dir="auto" title={title}>{highlightMatch(title, pattern, { before: 12, keepStart: 12 })}</strong>
        {hint && !field && <SessionLabel hint={hint} />}
        {active && <span className="switch-session" title="Active session"><IconTerminal role="img" aria-label="Active session" /></span>}
        {!thread.archived_at && thread.unread_count > 0 && <span className="unread-count" aria-label={`${thread.unread_count} unread`}>{thread.unread_count}</span>}
        <time dateTime={thread.last_activity_at}>{compactTime(thread.last_activity_at, now)}</time>
      </span>
      {hit && <span className="sidebar-detail sidebar-match" dir="auto">
        {field && pattern ? <SessionMatch field={field} pattern={pattern} /> : <>
          {reply && hit === thread.preview && <b>{reply} · </b>}
          <bdi>{highlightMatch(hit, pattern, { before: 24 })}</bdi>
        </>}
      </span>}
      {reading && !status && !draft && !hit ? <span className="sidebar-detail">
        <b>Resume · </b><bdi>{messageExcerpt(reading)}</bdi>
      </span> : hit !== preview && (urgent || state === "working" || (!hit && !draft)) && <span className="sidebar-detail">
        {state === "working" && <i className="dot" aria-label="Working" />}
        {reply && !status && <b>{reply} · </b>}
        <bdi>{preview}</bdi>
      </span>}
      {draft && <span className="sidebar-detail" data-kind={draft.kind}>
        <b>{draft.label} · </b><bdi>{draft.text}</bdi>
      </span>}
    </Link>
  );
  if (!onActions) return row;
  return (
    <div className="sidebar-entry" ref={entry}>
      {row}
      <button className="sidebar-more" type="button" tabIndex={-1} aria-label={`Actions for ${threadLabel(thread, hint)}`}
        title="Thread actions (→)" aria-haspopup="dialog"
        onClick={e => {
          const anchor = e.currentTarget.previousElementSibling;
          if (anchor instanceof HTMLElement) onActions(thread.id, anchor);
        }}>
        <IconMore aria-hidden />
      </button>
    </div>
  );
}
