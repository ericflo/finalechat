import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Avatar, ConfirmSheet, Link, Sheet } from "../components/Common";
import { ProjectShortcuts } from "../components/ProjectShortcuts";
import { SessionMatch } from "../components/SessionMatch";
import { highlightMatch } from "../components/highlightMatch";
import {
  IconAlert,
  IconArchive,
  IconBell,
  IconBellOff,
  IconBolt,
  IconBookmark,
  IconCheck,
  IconChevron,
  IconClock,
  IconClose,
  IconEdit,
  IconActivity,
  IconInbox,
  IconUnread,
  IconMore,
  IconPlus,
  IconQuestion,
  IconSearch,
  IconSelect,
  IconSettings,
  IconTerminal,
  IconTrash,
} from "../components/Icons";
import { useSessionStarters } from "../components/NewSession";
import { PendingQuestions, focusQuestion } from "../components/PendingQuestions";
import { QuestionCard } from "../components/QuestionCard";
import { ThreadCopies } from "../components/ThreadCopies";
import { StarAction, ThreadStar } from "../components/ThreadStar";
import { RenameSheet } from "../components/ThreadDetails";
import { TopBar } from "../components/TopBar";
import { EmptyThreads } from "../components/EmptyThreads";
import { InboxDrafts } from "../components/InboxDrafts";
import { LiveProblem, SessionLocation, useLiveStatus } from "../components/LiveInbox";
import { InboxLoading, InboxRecovery } from "../components/InboxLoading";
import { DeviceTip, InboxWelcome } from "../components/InboxWelcome";
import { navigate } from "../lib/router";
import {
  changeThreads,
  type BulkChange,
  deleteThread,
  markUnread,
  toast,
  updatePreference,
  usePreference,
  updateThread,
  useDraftPreview,
  useStore,
} from "../lib/store";
import { compactTime, fullDateTime, serverNow, useNow } from "../lib/time";
import type { Thread } from "../lib/types";
import { liveRelay, SessionMark } from "../components/Session";
import "./inbox.css";
import { useWideLayout } from "../lib/useWideLayout";
import { useQuestionCards } from "../lib/useQuestionCards";
import { useInboxSearch } from "../lib/useInboxSearch";
import { useLiveActivity } from "../lib/activity";
import {
  agentsDiffer,
  busyFor,
  byAttentionThenActivity,
  heldOrder,
  inboxViewPath,
  inView,
  isWorking,
  needsUser,
  recentProjectNames,
  relayBlocked,
  replySource,
  sessionMatch,
  sessionStatus,
  threadSummary,
  threadTitle,
  type InboxView,
  type OrderHold,
} from "../lib/inbox";

// The inbox unmounts while a thread is open, so what it remembers across
// that round trip lives here: the order it was showing, and the thread the
// reader just opened (its row is marked for a moment when they come back).
let orderHold: OrderHold | null = null;
let lastOpened = "";
function touchOrder() {
  if (orderHold) orderHold = { ...orderHold, touchedAt: serverNow() };
}

export function Inbox({ filter, view }: { filter: string | null; view: InboxView }) {
  const threads = useStore((s) => s.threads);
  const pending = useStore((s) => s.pending);
  const inboxLoaded = useStore((s) => s.inboxLoaded);
  const inboxProblem = useStore(s => s.inboxProblem);
  const fromSnapshot = useStore((s) => s.fromSnapshot);
  const older = useStore(s => s.olderThreadIds);
  const remote = usePreference("remote_mode");
  const live = useStore((s) => s.live);
  const tab = view === "archived" ? "archived" : "active";
  const all = useMemo(() => Object.values(threads), [threads]);
  const {
    query, setQuery, searchInput, term, searching, searchDone, match, matches, status,
    more, archivePending, loadNext, loadingPage, pageFailed,
  } = useInboxSearch(all, view);
  const searchMessages = () => {
    if (Array.from(term).length > 200) {
      toast("Use 200 characters or fewer to search messages.", "error");
      return;
    }
    navigate("/search", { searchQuery: term });
  };
  const wide = useWideLayout("inbox");
  const brand = useRef<HTMLSpanElement>(null);
  const [quickSearch, setQuickSearch] = useState(false);
  // Snapshot the names on focus so live updates cannot move a button
  // between a press and its release.
  const [projects, setProjects] = useState<string[]>([]);
  const [revealQuestions, setRevealQuestions] = useState(false);
  const hasAnswerDraft = useStore(s => s.pending.some(q => {
    const draft = s.questionDrafts[q.id];
    return draft && !draft.action && (draft.selected.length > 0 || !!draft.text.trim());
  }));
  const [collapsedIds, setCollapsedIds] = useState<string[]>([]);
  const cards = useQuestionCards(pending);
  const questionsToggle = useRef<HTMLButtonElement>(null);
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const rowMenu = rowMenuId ? threads[rowMenuId] : undefined;
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [progress, setProgress] = useState<{ label: string; done: number; total: number } | null>(null);
  const bulkBusy = !!progress;
  // Only agents connected right now: one that went quiet weeks ago is not
  // something to start a session on.
  const starters = useSessionStarters().starters.filter((s) => s.online);
  const start = starters.length > 1 ? "/new" : starters[0] ? `/new/${starters[0].resource.id}` : undefined;
  const rangeAnchor = useRef<string | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const needsYou = filter === "needs-you";

  // Bulk selection lives here (not in the store): it clears whenever the
  // visible set changes meaning — tab switch, new search — or after delete.
  const switchView = (next: InboxView) => {
    if (next !== view) navigate(inboxViewPath(next), { replace: true, transition: false });
    setSelected(new Set());
  };
  useEffect(() => {
    setSelected(new Set());
    rangeAnchor.current = null;
  }, [query, view]);
  // Remember the thread, not its position. Updates can insert rows between
  // clicks, and a deferred state updater must still see the original anchor.
  const toggleSelectRange = useCallback(
    (id: string, index: number, extend: boolean, ids: string[]) => {
      const anchor = rangeAnchor.current;
      const start = extend && anchor ? ids.indexOf(anchor) : -1;
      rangeAnchor.current = id;
      setSelected(prev => {
        const next = new Set(prev);
        if (anchor && start >= 0 && start !== index) {
          const on = prev.has(anchor);
          for (const key of ids.slice(Math.min(start, index), Math.max(start, index) + 1)) {
            if (on) next.add(key);
            else next.delete(key);
          }
        } else if (prev.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [],
  );
  // Long-press / right-click enters select mode with the row pre-selected.
  const enterSelect = useCallback((id: string) => {
    setSelectMode(true);
    setSelected(new Set([id]));
    rangeAnchor.current = id;
  }, []);
  const toggleSelectMode = () => {
    rangeAnchor.current = null;
    setSelectMode((v) => {
      if (v) setSelected(new Set());
      return !v;
    });
  };

  const now = useNow(15000);
  // Using the list holds its order (see lib/inbox.ts). Coming back from a
  // thread and leaving for one both count, so the order survives a round trip.
  useEffect(() => {
    touchOrder();
    const events = ["pointerdown", "keydown", "wheel", "touchmove"] as const;
    events.forEach((e) => window.addEventListener(e, touchOrder, { capture: true, passive: true }));
    return () => {
      events.forEach((e) => window.removeEventListener(e, touchOrder, true));
      touchOrder();
    };
  }, []);
  // The row of the thread the reader just came back from, marked briefly.
  const [returned, setReturned] = useState(() => lastOpened);
  useEffect(() => {
    lastOpened = "";
    if (!returned) return;
    const t = window.setTimeout(() => setReturned(""), 2200);
    return () => window.clearTimeout(t);
  }, [returned]);

  const showAgent = useMemo(() => agentsDiffer(all), [all]);
  const viewCounts = useMemo(() => {
    let unread = 0;
    let working = 0;
    let active = 0;
    let archived = 0;
    for (const t of matches) {
      if (t.archived_at) {
        archived++;
        continue;
      }
      if (inView(t, "unread", now)) unread++;
      if (isWorking(t, now)) working++;
      if (live[t.id]) active++;
    }
    return { unread, working, active, archived };
  }, [matches, now, live]);

  const { stars, rest } = useMemo(() => {
    // All includes the archive during search. Other filters always narrow the result.
    const latest = matches
      .filter((t) => (searching && view === "all") || inView(t, view, now, live))
      .filter((t) => !needsYou || needsUser(t, now, live))
      .sort((a, b) => byAttentionThenActivity(a, b, now, live));
    orderHold = heldOrder(
      orderHold,
      `${view}|${needsYou ? "needs" : ""}|${term.toLowerCase()}`,
      latest.map((t) => t.id),
      serverNow(),
      older,
    );
    const byId = new Map(latest.map((t) => [t.id, t]));
    const rows = orderHold.ids.flatMap(id => byId.get(id) ?? []);
    // Starring moves only that thread. Keep the underlying order intact
    // so removing the star returns it to its place in the active list.
    if (view !== "all" || searching || needsYou) return { stars: [], rest: rows };
    const stars = rows.filter(t => t.starred);
    const rest = rows.filter(t => !t.starred);
    // A lone favorite already has its own star. Save the space of a heading.
    return stars.length >= 2 ? { stars, rest } : { stars: [], rest: [...stars, ...rest] };
  }, [matches, view, term, searching, needsYou, now, live, older]);

  // A folded group is absent from keyboard navigation, range selection
  // and bulk actions. Searching or filtering always includes its threads.
  const starsKey = "fc.folded-stars." + useStore(s => s.user && s.user.id);
  const [folded, setFolded] = useState(() => {
    try { return sessionStorage.getItem(starsKey) === "1"; }
    catch { return false; }
  });
  const list = useMemo(() => folded || !stars.length ? rest : [...stars, ...rest], [stars, rest, folded]);
  const toggleStars = () => {
    setFolded(!folded);
    try { sessionStorage.setItem(starsKey, folded ? "0" : "1"); }
    catch { /* The choice still applies on this screen. */ }
  };
  const selectedIds = useMemo(() => [...selected], [selected]);
  // Indeterminate state for the header select-all checkbox.
  useEffect(() => {
    const el = selectAllRef.current;
    if (el) {
      el.indeterminate =
        selectedIds.length > 0 && selectedIds.length < list.length;
    }
  }, [selectedIds, list.length]);
  // Never act on invisible threads after a live change or a search refresh.
  useEffect(() => {
    const visible = new Set(list.map((t) => t.id));
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (visible.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [list]);
  const allMuted =
    selectedIds.length > 0 &&
    selectedIds.every((id) => threads[id]?.muted);
  const plural = (n: number, what: string) =>
    `${n} thread${n === 1 ? "" : "s"} ${what}`;

  // In an All search the selection can contain both kinds. Undo must
  // never unarchive a thread that was already archived before the action.
  const archiving = selectedIds.length ? selectedIds.some((id) => !threads[id]?.archived_at) : tab !== "archived";
  const applySelection = async (change: BulkChange, label: string, past: string) => {
    if (bulkBusy) return;
    const ids = "archived" in change && change.archived ? selectedIds.filter(id => !threads[id]?.archived_at) : selectedIds;
    if (!ids.length) return;
    const report = (done: number) => setProgress({ done, total: ids.length, label });
    report(0);
    const { changed, remaining, error } = await changeThreads(ids, change, report);
    setProgress(null);
    const undo = "archived" in change && changed.length ? {
      label: "Undo",
      onClick: async () => {
        const result = await changeThreads(changed, { archived: !change.archived });
        if (result.error) toast(`Undid ${result.changed.length} of ${changed.length} changes. ${result.error}`, "error");
      },
    } : undefined;
    if (error) {
      const pending = new Set(remaining);
      setSelected(prev => new Set([...prev].filter(id => pending.has(id))));
      toast(changed.length ? `${changed.length} of ${ids.length} ${past}. ${error}` : error, "error", undo);
      return;
    }
    if ("archived" in change || "delete" in change) {
      setSelected(new Set());
      if ("delete" in change && list.length === ids.length) setSelectMode(false);
    }
    if (changed.length) toast(plural(changed.length, past), "success", undo);
    else toast("These threads are no longer available.", "info");
  };

  const toggleRemote = () =>
    updatePreference("remote_mode", !remote.on)
      .then(saved => saved &&
        toast(
          remote.on
            ? "Remote mode off · agents use the terminal again"
            : "Remote mode on · Connected agents can wait for replies here",
          "success",
        ),
      )
      .catch((e) =>
        toast(e instanceof Error ? e.message : "Could not update", "error"),
      );

  // Search temporarily folds the questions above the input. Leave both
  // the answer forms and the ordinary disclosure preference intact.
  const singleColumn = !wide && !needsYou && pending.length > 0;
  const finding = singleColumn && (quickSearch || searching);
  const collapsedQuestions = finding ? !revealQuestions : pending.every(q => collapsedIds.includes(q.id));
  const finishSearch = () => {
    setQuery("");
    setQuickSearch(false);
    setProjects([]);
    setRevealQuestions(false);
    searchInput.current?.blur();
  };
  useLayoutEffect(() => {
    if (!finding || !collapsedQuestions || document.activeElement !== searchInput.current) return;
    // If a tall card had already scrolled away, collapsing it can leave
    // the field behind the sticky header on mobile browsers.
    window.scrollTo(0, 0);
  }, [finding, collapsedQuestions, searchInput]);
  const showThreads = !needsYou || list.length > 0 || !inboxLoaded;
  const waitingForInbox = !inboxLoaded && !searching && tab === "active";
  const liveStatus = useLiveStatus(view === "live" && !waitingForInbox);
  const sessionProblem = liveStatus === "unavailable" || liveStatus === "partial";
  const findingSessions = liveStatus === "loading" && !list.length;

  const offset = folded ? 0 : stars.length;
  const renderRow = (t: Thread, index: number) => (
    <ThreadRow key={t.id} t={t} activeView={view === "live"} match={match} showAgent={showAgent} returned={returned === t.id}
      onMenu={() => setRowMenuId(t.id)} selectMode={selectMode} disabled={bulkBusy} selected={selected.has(t.id)}
      onToggleSelect={event => toggleSelectRange(t.id, index, !!event?.shiftKey, list.map(x => x.id))}
      onEnterSelect={() => enterSelect(t.id)}
    />
  );

  return (
    <div className={`page inbox${pending.length > 0 && showThreads ? " with-questions" : ""}`}
      onClickCapture={event => {
        // Waiting for click (not blur) keeps the row the user tapped in place.
        if (projects.length && !(event.target as Element).closest(".inbox-tools .search, .project-shortcuts")) setProjects([]);
      }}>
      <TopBar
        big
        title={<><img src="/icons/icon-192.png" width="36" height="36" alt="" /><span ref={brand} tabIndex={-1}>Finalechat</span></>}
        subtitle={<InboxSummary questions={pending.length} unread={viewCounts.unread} working={viewCounts.working}
          onReturn={() => brand.current?.focus({ preventScroll: true })} />}
        right={
          <>
            <button
              type="button"
              className={`remote-chip ${remote.on ? "on" : ""}`}
              aria-pressed={remote.on}
              disabled={remote.saving}
              aria-busy={remote.saving}
              title={
                remote.on
                  ? "Remote mode is on: agents wait for your replies from here"
                  : "Remote mode is off: agents use the terminal"
              }
              onClick={toggleRemote}
            >
              <span className="remote-indicator" aria-hidden />
              {remote.saving ? "Saving…" : remote.on ? "Remote on" : "Remote off"}
            </button>
            {start && (
              <button type="button" className="icon-btn new-session" aria-label="New session" title="Start a new agent session" onClick={() => navigate(start)}>
                <IconPlus aria-hidden /><span>New session</span>
              </button>
            )}
            <Link href="/settings" className="icon-btn" aria-label="Settings">
              <IconSettings />
            </Link>
          </>
        }
      />
      <div className="page-body">
        {needsYou && (
          <div className="filter-row">
            <span className="filter-chip">
              Needs you · {list.length}
              <button
                type="button"
                aria-label="Show everything"
                onClick={() => navigate("/", { replace: true })}
              >
                <IconClose />
              </button>
            </span>
          </div>
        )}

        <div className="inbox-columns">
          {pending.length > 0 ? (
            <section className="inbox-questions" aria-label="Pending questions">
              <div className="questions-heading">
                <h2>
                  <button
                    type="button"
                    ref={questionsToggle}
                    className="questions-toggle"
                    aria-expanded={!collapsedQuestions}
                    aria-controls="inbox-questions"
                    onClick={() => {
                      cards.release();
                      if (finding) setRevealQuestions(collapsedQuestions);
                      else setCollapsedIds(collapsedQuestions ? [] : pending.map(q => q.id));
                    }}
                  >
                    <IconQuestion aria-hidden />
                    Needs you <span className="count" aria-live="polite">{pending.length}</span>
                    {collapsedQuestions && hasAnswerDraft && <span className="answer-draft">Draft</span>}
                    <IconChevron aria-hidden className="disclosure" />
                  </button>
                </h2>
                <PendingQuestions questions={pending} onReveal={q => {
                  setCollapsedIds([]);
                  if (finding) setRevealQuestions(true);
                  if (!cards.visible.includes(q)) cards.expand();
                }} />
                {singleColumn && (finding || !collapsedQuestions) && (
                  <button className="questions-search" type="button" disabled={bulkBusy}
                    aria-label={finding ? "Close thread search" : "Go to thread search"}
                    onClick={() => {
                      if (finding) finishSearch();
                      else searchInput.current?.focus({ preventScroll: true });
                    }}>
                    {finding ? "Done" : <><IconSearch aria-hidden /><span>Search</span></>}
                  </button>
                )}
              </div>
              <div id="inbox-questions" className="thread-list cards" hidden={collapsedQuestions}
                onPointerDownCapture={event => cards.hold(event.target)}
                onFocusCapture={event => {
                  cards.hold(event.target);
                  // Keep an answer in focus if the tablet rotates mid-edit.
                  if (searching || quickSearch) setRevealQuestions(true);
                }}>
                {cards.visible.map((q) => (
                  <QuestionCard key={q.id} q={q} showThread showAgent={showAgent} />
                ))}
                {pending.length > 2 && (
                  <button
                    type="button"
                    className="btn block"
                    aria-live="polite"
                    aria-atomic="true"
                    onClick={() => {
                      if (cards.expanded) {
                        cards.showFewer();
                        // Removing a tall stack can leave the reader deep in the thread list.
                        questionsToggle.current?.focus({ preventScroll: true });
                        questionsToggle.current?.scrollIntoView({ block: "start" });
                        return;
                      }
                      cards.expand();
                      if (cards.arrivals[0]) focusQuestion(cards.arrivals[0], true);
                    }}
                  >
                    {cards.expanded
                      ? "Show fewer"
                      : `${pending.length - 2} more question${pending.length === 3 ? "" : "s"}`}
                    {cards.arrivals.length > 0 && <span className="question-arrivals">{cards.arrivals.length} new</span>}
                  </button>
                )}
              </div>
            </section>
          ) : (
            needsYou &&
            list.length === 0 && (
              <div className="empty compact">
                <div className="glyph ok">
                  <IconCheck />
                </div>
                <h2>All caught up</h2>
                <p>No agent is waiting on you right now.</p>
              </div>
            )
          )}

          {/* Under the Needs-you shortcut the caught-up card is the whole empty state. */}
          {showThreads && (
            <section className="inbox-threads" aria-label="Threads">
              <div className="inbox-controls">
                {!needsYou && (
                  <div className="inbox-tools">
                    <div className="search">
                      <IconSearch aria-hidden />
                      <input
                        ref={searchInput}
                        disabled={bulkBusy}
                        type="search"
                        enterKeyHint="search"
                        aria-keyshortcuts="Control+k Meta+k ArrowDown"
                        aria-description={selectMode ? "Down Arrow moves to the first checkbox." : "Down Arrow moves to the first thread. Enter searches all messages."}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.nativeEvent.isComposing && searching && !selectMode) {
                            e.preventDefault();
                            searchMessages();
                          }
                          if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            if (query) setQuery("");
                            else finishSearch();
                          }
                        }}
                        aria-label="Search threads"
                        placeholder="Search threads"
                        onFocus={() => {
                          if (!selectMode && view === "all") setProjects(recentProjectNames(all));
                          if (singleColumn) {
                            setQuickSearch(true);
                            setRevealQuestions(false);
                          }
                        }}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                      {query ? (
                        <button type="button" aria-label="Clear search" disabled={bulkBusy} onClick={() => {
                          setQuery("");
                          searchInput.current?.focus();
                        }}><IconClose aria-hidden /></button>
                      ) : (
                        <kbd aria-hidden>{/Mac/.test(navigator.platform) ? "⌘ K" : "Ctrl K"}</kbd>
                      )}
                    </div>
                    {!query && !selectMode && view === "all" && projects.length > 0 && (
                      <ProjectShortcuts names={projects} onEscape={() => searchInput.current?.focus()}
                        onPick={(name, keyboard) => {
                          setQuery(name);
                          if (keyboard) searchInput.current?.focus({ preventScroll: true });
                          else searchInput.current?.blur();
                        }} />
                    )}
                    {!selectMode && !searching && !needsYou && view === "all" && list.length > 0 && (
                      <Link className="btn small board-link" href="/board" aria-label="Watchlist" title="Watchlist">
                        <IconActivity aria-hidden /><span>Watchlist</span>
                      </Link>
                    )}
                    {!selectMode && (
                      <Link className="btn small saved-link" href="/saved" aria-label="Saved messages" title="Saved messages">
                        <IconBookmark aria-hidden /><span>Saved</span>
                      </Link>
                    )}
                    <button
                      type="button"
                      className={`btn small select-toggle ${selectMode ? "primary" : ""}`}
                      aria-pressed={selectMode}
                      aria-label={selectMode ? "Done selecting" : "Select threads"}
                      title={selectMode ? undefined : "Select threads"}
                      disabled={bulkBusy || (!selectMode && !list.length)}
                      onClick={toggleSelectMode}
                    >
                      {selectMode ? (
                        "Done"
                      ) : (
                        <>
                          <IconSelect aria-hidden />
                          <span className="label">Select</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
                <div className="threads-head">
                  {selectMode ? (
                    <label className="select-all">
                      <input
                        ref={selectAllRef}
                        disabled={bulkBusy}
                        type="checkbox"
                        className="select-box"
                        aria-label="Select all visible threads"
                        checked={
                          list.length > 0 && selectedIds.length === list.length
                        }
                        onChange={() =>
                          setSelected((prev) =>
                            prev.size === list.length
                              ? new Set()
                              : new Set(list.map((t) => t.id)),
                          )
                        }
                      />
                      {selectedIds.length === 0
                        ? "None selected"
                        : `${selectedIds.length} selected`}
                    </label>
                  ) : needsYou ? (
                    <span className="threads-label">Threads that need you</span>
                  ) : (
                    <div className="view-chips" role="group" aria-label="Show">
                      {(
                        [
                          ["all", "All", 0, IconInbox],
                          ["unread", "Unread", viewCounts.unread, IconBell],
                          ["working", "Working", viewCounts.working, IconBolt],
                          ["live", "Active", viewCounts.active, IconTerminal],
                          ["archived", "Archived", searching ? viewCounts.archived : 0, IconArchive],
                        ] as const
                      ).map(([key, label, n, Icon]) => (
                        <button
                          key={key}
                          type="button"
                          className={`view-chip ${key} ${view === key ? "active" : ""}`}
                          aria-pressed={view === key}
                          onClick={() => switchView(key)}
                        >
                          <span className="view-label">{label}</span>
                          <span className="view-symbol">
                            <Icon aria-hidden />
                            {n > 0 && <span className="n">{n}</span>}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              {sessionProblem && <LiveProblem partial={liveStatus === "partial"} hasRows={!!list.length} />}
              {searching && (!sessionProblem || !!list.length) && !findingSessions && (
                <div className="search-results" role="status">
                  <span>
                    {list.length} {list.length === 1 ? "match" : "matches"}
                    {status && ` · ${status}`}
                  </span>
                  {view !== "all" && matches.length > list.length && !selectMode && (
                    <button type="button" onClick={() => switchView("all")}>Show all {matches.length}</button>
                  )}
                  {!selectMode && (
                    <button className="search-messages" type="button" onClick={searchMessages}>Search all messages</button>
                  )}
                </div>
              )}
              {inboxLoaded && !selectMode && !searching && !needsYou && view === "all" && (
                <InboxDrafts now={now} list={list} />
              )}
              {waitingForInbox && inboxProblem ? (
                <InboxRecovery />
              ) : findingSessions ? (
                <InboxLoading label="Checking active sessions" />
              ) : waitingForInbox || (searching && !searchDone && !list.length) || (archivePending && !list.length) ? (
                <InboxLoading label={searching ? "Searching threads" : tab === "archived" ? "Loading archive" : "Loading inbox"} />
              ) : view === "all" && !all.length && !pending.length && !searching && !fromSnapshot ? (
                <InboxWelcome start={start} />
              ) : !stars.length && !rest.length ? (
                pageFailed || loadingPage || sessionProblem ? null : more ? (
                  <p className="page-hint">No matches in the threads loaded so far.</p>
                ) : <EmptyThreads view={view} searching={searching} otherMatches={matches.length > 0}
                  onView={switchView} start={start} activeCount={viewCounts.active} />
              ) : (
                <>
                  {stars.length > 0 && (
                    <div className={`thread-list grouped starred-list${fromSnapshot ? " stale" : ""}`}>
                      <h2>
                        <button type="button" className="starred-toggle" aria-expanded={!folded}
                          aria-controls="inbox-starred" onClick={toggleStars} disabled={bulkBusy}>
                          <span aria-hidden="true"><ThreadStar /></span>
                          Starred <span className="starred-count">{stars.length}</span>
                          {folded && <StarredSummary threads={stars} now={now} />}
                          <IconChevron aria-hidden />
                        </button>
                      </h2>
                      <div id="inbox-starred" role="group" aria-label="Starred threads" hidden={folded}>{!folded && stars.map(renderRow)}</div>
                    </div>
                  )}
                  {rest.length > 0 && (
                    <div className={`thread-list grouped${fromSnapshot ? " stale" : ""}`}>
                      {rest.map((t, index) => renderRow(t, index + offset))}
                    </div>
                  )}
                </>
              )}
              {!waitingForInbox && !findingSessions && (more || pageFailed || loadingPage) && (
                <div className="inbox-pages">
                  {pageFailed && (
                    <p role="alert">Couldn’t load {searching ? "search results" : tab === "archived" ? "archived threads" : "older threads"}.</p>
                  )}
                  <button type="button" className="btn" disabled={loadingPage} onClick={loadNext}>
                    {loadingPage ? "Loading…" : pageFailed ? "Retry" :
                      searching ? "Load more matches" : tab === "archived" ? "Load older archived threads" : "Load older threads"}
                  </button>
                </div>
              )}
              {inboxLoaded && !fromSnapshot && !needsYou && !searching && !selectMode && view === "all" && (
                <DeviceTip />
              )}
            </section>
          )}
        </div>
      </div>
      {selectMode && (
        <div
          className="bulk-bar"
          role="toolbar"
          aria-label="Bulk actions"
          aria-busy={bulkBusy}
        >
          <div className="bulk-count">
            {progress ? (
              <>
                <span role="status">{progress.label} {progress.done} of {progress.total}</span>
                <progress aria-label={progress.label} value={progress.done} max={progress.total} />
              </>
            ) : (
              <>
                <span aria-live="polite">{selected.size} selected</span>
                {selected.size < list.length && (
                  <button type="button" aria-label="Select all visible" onClick={() => setSelected(new Set(list.map(t => t.id)))}>
                    Select all {list.length}
                  </button>
                )}
                {selected.size > 0 && <button type="button" onClick={() => setSelected(new Set())}>Clear</button>}
              </>
            )}
          </div>
          <div className="bulk-actions">
            <button type="button" disabled={!selected.size || bulkBusy}
              onClick={() => void applySelection({ archived: archiving }, archiving ? "Archiving" : "Restoring", archiving ? "archived" : "restored")}>
              <IconArchive />{archiving ? "Archive" : "Unarchive"}
            </button>
            <button type="button" disabled={!selected.size || bulkBusy}
              onClick={() => void applySelection({ muted: !allMuted }, allMuted ? "Unmuting" : "Muting", allMuted ? "unmuted" : "muted")}>
              {allMuted ? <IconBell /> : <IconBellOff />}{allMuted ? "Unmute" : "Mute"}
            </button>
            <button type="button" disabled={!selected.size || bulkBusy}
              onClick={() => void applySelection({ mark_read: true }, "Marking read", "marked read")}>
              <IconCheck />Mark read
            </button>
            <button type="button" className="danger" disabled={!selected.size || bulkBusy} onClick={() => setConfirmBulkDelete(true)}>
              <IconTrash />Delete
            </button>
          </div>
        </div>
      )}
      {confirmBulkDelete && (
        <ConfirmSheet
          title={`Delete ${selectedIds.length} thread${selectedIds.length === 1 ? "" : "s"}?`}
          body="Everything in the selected threads is removed for good. This cannot be undone."
          confirmLabel="Delete threads"
          danger
          onClose={() => setConfirmBulkDelete(false)}
          onConfirm={() => void applySelection({ delete: true }, "Deleting", "deleted")}
        />
      )}
      {rowMenu && (
        <RowSheet
          key={rowMenu.id} t={rowMenu}
          onClose={() => setRowMenuId(open => open === rowMenu.id ? null : open)}
        />
      )}
    </div>
  );
}

function StarredSummary({ threads, now }: { threads: Thread[]; now: number }) {
  const live = useStore(s => s.live);
  const waiting = threads.filter(t => needsUser(t, now, live)).length;
  const unread = threads.filter(t => inView(t, "unread", now)).length;
  const working = threads.filter(t => isWorking(t, now)).length;
  return (
    <span className="starred-summary">
      {waiting > 0 && <span className="waiting">{waiting} need{waiting === 1 ? "s" : ""} you</span>}
      {unread > 0 && <span className="unread">{unread} unread</span>}
      {working > 0 && <span className="working">{working} working</span>}
    </span>
  );
}

// Use the same counts as the filters, including waiting questions in
// Unread. The app badge counts only unmuted threads across all pages.
function InboxSummary({ questions, unread, working, onReturn }: {
  questions: number; unread: number; working: number; onReturn: () => void;
}) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const update = () => setAway(window.scrollY > 128);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  if (away) {
    return (
      <button type="button" className="inbox-to-top" onClick={() => {
        // The button disappears as we scroll. Keep the next Tab at the top.
        onReturn();
        const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "instant" });
      }}>
        <IconChevron aria-hidden /> Back to top
      </button>
    );
  }
  if (!questions && !unread && !working) return null;
  return (
    <span className="inbox-summary">
      {questions > 0 && <span className="questions">{questions} question{questions === 1 ? "" : "s"}</span>}
      {unread > 0 && <span>{unread} unread</span>}
      {working > 0 && <span className="working">{working} working</span>}
    </span>
  );
}

/**
 * One thread. The title says which thread it is and the summary says what it
 * is about; both stay put whatever the agent is doing. What is happening now
 * goes on its own line underneath: the question that is waiting, the agent's
 * live status, or the newest message while it is unread. The bar down the
 * left edge says the same thing at a glance (amber: needs you, green:
 * working, accent: unread).
 */
function ThreadRow({
  t,
  activeView,
  match,
  showAgent,
  returned,
  onMenu,
  selectMode,
  disabled,
  selected,
  onToggleSelect,
  onEnterSelect,
}: {
  t: Thread;
  activeView: boolean;
  match: RegExp | null;
  showAgent: boolean;
  returned: boolean;
  onMenu: () => void;
  selectMode?: boolean;
  disabled?: boolean;
  selected?: boolean;
  onToggleSelect?: (e?: { shiftKey?: boolean }) => void;
  onEnterSelect?: () => void;
}) {
  // Archived threads stay quiet in the list until the user unarchives or
  // replies to them: trailing messages, status updates or a session still
  // winding down must not light up an archived row.
  const archived = !!t.archived_at;
  const unread = !archived && t.unread_count > 0;
  const needs = !archived && t.pending_questions > 0;
  const session = useStore((s) => (archived ? undefined : s.live[t.id]));
  const stopping = useStore((s) => !archived && !!s.stopping[t.id]);
  const relayed = session ? liveRelay(t) : null;
  const liveActivity = useLiveActivity(archived ? null : t.activity);
  // An agent waiting on the user is not working, and never looks like it.
  // Only a relayed agent stopped on its screen says so here, in amber: it
  // waits on the user to look.
  const blocked = !!relayed && relayBlocked(t) && liveActivity?.kind === "waiting";
  const activity = liveActivity?.kind === "waiting" && !blocked ? null : liveActivity;
  const draft = useDraftPreview(t.id);
  const now = useNow(30000);
  const pressTimer = useRef<number | undefined>(undefined);
  const suppressClick = useRef(false);
  const summary = threadSummary(t);
  // A blocked agent waits on the user as a question does: amber marker,
  // listed under Needs you and sorted with the questions.
  const state = needs || blocked ? "needs-you" : activity ? "working" : unread ? "unread" : "";

  // A long-press can also fire contextmenu and click. Only the first
  // event should enter selection or toggle a row.
  const endPress = () => window.clearTimeout(pressTimer.current);
  useEffect(() => () => window.clearTimeout(pressTimer.current), []);
  const selectRow = () => {
    suppressClick.current = true;
    if (selectMode) onToggleSelect?.();
    else onEnterSelect?.();
  };
  const presses = {
    onPointerDown: (e: React.PointerEvent) => {
      suppressClick.current = false;
      endPress();
      if (!e.isPrimary || e.button !== 0) return;
      pressTimer.current = window.setTimeout(() => {
        navigator.vibrate?.(8);
        selectRow();
      }, 480);
    },
    onPointerUp: endPress,
    onPointerLeave: endPress,
    onPointerCancel: endPress,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      endPress();
      if (!suppressClick.current) selectRow();
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (suppressClick.current && e.detail > 0) {
        e.preventDefault();
        e.stopPropagation();
      } else if (selectMode && e.shiftKey && !(e.target instanceof HTMLInputElement)) {
        // Firefox does not consistently forward Shift from a label to its input.
        e.preventDefault();
        onToggleSelect?.({ shiftKey: true });
      }
      suppressClick.current = false;
    },
  };

  const highlight = (text: string) => highlightMatch(text, match, { before: 46, wide: 104 });
  const reply = t.preview_sender === "user" && t.preview ? replySource(t.preview_origin) : null;
  const preview = (
    <>
      {reply && <span dir="ltr" className="who">{reply} · </span>}
      {t.preview_sender === "question" && <span dir="ltr" className="asked">Asked: </span>}
      <bdi>{highlight(t.preview)}</bdi>
    </>
  );
  // The line for what is happening now. With no summary the newest message
  // stands in for it above, so it is not repeated here.
  // A summary can keep saying "waiting" after the user has replied.
  // Keep the reply visible until the next update takes its place.
  const previewFoot = !!(summary && t.preview && !needs && !activity && (unread || reply));
  // In Active show the reason for a wait when this line is free.
  // A normal wait is quiet and never gets a working indicator.
  const status = activity ?? (activeView && !previewFoot && liveActivity?.text !== summary && liveActivity?.text !== t.preview ? liveActivity : null);
  let foot: React.ReactNode = null;
  if (needs && summary) {
    foot = (
      <span className="foot-text needs">
        <span className="asked">
          {t.pending_questions > 1 ? `${t.pending_questions} questions` : "Asked"}
          {t.preview_sender === "question" && t.preview ? ": " : ""}
        </span>
        {t.preview_sender === "question" ? highlight(t.preview) : ""}
      </span>
    );
  } else if (status && !needs) {
    foot = (
      <>
        <span className={`foot-text live ${status.kind}${blocked ? " blocked" : ""}`}>
          {status.kind === "waiting" && !blocked ? <IconClock aria-hidden /> : <span className="live-dot" aria-hidden />}
          <span className="live-text">{status.text}</span>
        </span>
        <span className="foot-time" title={status.kind === "waiting" ? "How long it has been waiting" : "How long the agent has been busy"}>
          {busyFor(status.since, now)}
        </span>
      </>
    );
  } else if (previewFoot) {
    foot = <span className={`foot-text ${reply ? "outgoing" : "new"}`}>{preview}</span>;
  }

  const title = threadTitle(t);
  const agent = (showAgent || match?.test(t.agent)) && t.title && t.agent;
  const archivedMatch = match && archived;
  // Live status or a pending question can occupy the line that would
  // otherwise explain the hit. Show that excerpt once, alongside the status.
  const showsPreview = !summary || previewFoot || (needs && t.preview_sender === "question");
  let extra: React.ReactNode = null;
  if (match && !match.test(title) && !match.test(summary) && !match.test(t.agent)) {
    if (match.test(t.preview)) {
      if (!showsPreview) extra = preview;
    } else if (t.external_id && match.test(t.external_id)) {
      extra = <><span className="match-label">ID</span> <bdi>{highlightMatch(t.external_id, match, { before: 12 })}</bdi></>;
    } else {
      const field = sessionMatch(t, match);
      if (field) extra = <SessionMatch field={field} pattern={match} />;
    }
  }
  const className = `thread-row ${state} ${unread ? "unread" : ""} ${returned ? "returned" : ""}`;
  const content = (
    <div className="thread-main">
      <div className="thread-head">
        <div className="thread-labels">
          <div className="thread-name">
            {t.starred && <ThreadStar />}
            <span dir="auto" className="thread-title" title={title}>{highlightMatch(title, match, { before: 16, wide: 94, keepStart: 20 })}</span>
          </div>
          {(agent || session || archivedMatch || t.muted) && (
            <span className="thread-context">
              {agent && <bdi className="thread-agent" title={agent}>{highlightMatch(agent, match, { before: 7 })}</bdi>}
              {session && <SessionMark relay={relayed} stopping={stopping}
                status={activeView ? sessionStatus(needs || blocked, liveActivity, relayed) : undefined} />}
              {archivedMatch && <span className="pill muted">Archived</span>}
              {t.muted && <IconBellOff className="muted-icon" aria-label="Muted" />}
            </span>
          )}
        </div>
        <span className="thread-side">
          {unread && (
            <span
              className="unread-count"
              aria-label={`${t.unread_count} unread`}
            >
              {t.unread_count > 99 ? "99+" : t.unread_count}
            </span>
          )}
          <span title={fullDateTime(t.last_activity_at)}>
            {compactTime(t.last_activity_at, now)}
          </span>
        </span>
      </div>
      <div className="thread-updates">
        <div dir="auto" title={summary || t.preview} className={`thread-summary ${summary ? "" : "is-preview"}`}>
          {summary ? (
            highlight(summary)
          ) : t.preview ? (
            preview
          ) : (
            <em>No messages yet</em>
          )}
        </div>
        {activeView && !match && <SessionLocation thread={t} />}
        {extra && <div className="thread-match" dir="auto">{extra}</div>}
        {foot && <div className="thread-foot">{foot}</div>}
        {draft && (
          <div className="thread-draft" data-kind={draft.kind}>
            <span className="draft-tag">
              {draft.kind === "failed" ? <IconAlert aria-hidden /> : draft.kind === "draft" ? <IconEdit aria-hidden /> : <IconClock aria-hidden />}
              {draft.label}
            </span>
            <bdi className="foot-text">{draft.text}</bdi>
          </div>
        )}
      </div>
    </div>
  );
  if (selectMode) {
    return (
      <label {...(disabled ? {} : presses)} className={`${className} selecting ${selected ? "selected" : ""}`}>
        <span className="select-hit">
          <input type="checkbox" className="select-box" data-search-result="" disabled={disabled} aria-label={`Select ${title}`} checked={!!selected}
            onChange={e => onToggleSelect?.({ shiftKey: (e.nativeEvent as MouseEvent).shiftKey })} />
        </span>
        {content}
      </label>
    );
  }
  return (
    <div className="thread-entry">
      <Link {...presses} href={`/t/${t.id}`} data-search-result="" data-scroll-anchor={`/t/${t.id}`} className={className}
        onClick={() => { lastOpened = t.id; }}>
        {content}
      </Link>
      <button type="button" className="icon-btn thread-actions" aria-label={`Actions for ${title}`}
        title="Thread actions" aria-haspopup="dialog" onClick={onMenu}><IconMore aria-hidden /></button>
    </div>
  );
}

/** Actions for one thread without opening it. */
function RowSheet({ t, onClose }: { t: Thread; onClose: () => void }) {
  const [panel, setPanel] = useState<"actions" | "edit" | "delete">("actions");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = threadTitle(t);
  if (panel === "edit") return <RenameSheet thread={t} onClose={onClose} />;
  if (panel === "delete") {
    return (
      <ConfirmSheet
        title="Delete this thread?"
        body={<>Everything in “<bdi>{title}</bdi>” is removed for good. This cannot be undone.</>}
        confirmLabel="Delete thread"
        danger
        onClose={onClose}
        onConfirm={() =>
          deleteThread(t.id)
            .then(() => toast("Thread deleted"))
            .catch((e) => toast(e.message, "error"))
        }
      />
    );
  }

  const run = async (action: () => Promise<unknown>, message: string, undo?: () => Promise<void>) => {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await action();
      onClose();
      toast(message, "success", undo ? {
        label: "Undo",
        onClick: () => void undo().catch(e => toast(e.message, "error")),
      } : undefined);
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : "Couldn’t update this thread. Try again.");
    }
  };
  const archived = !!t.archived_at;
  return (
    <Sheet onClose={onClose} label="Thread actions" className="row-actions thread-options">
      <div className="sheet-title">
        <Avatar name={t.agent || title} small />
        <span dir="auto">{title}</span>
        <button type="button" className="icon-btn" aria-label="Close thread actions" onClick={onClose}><IconClose /></button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="thread-tools">
        {t.unread_count > 0 ? (
          <button type="button" className="item" disabled={busy}
            onClick={() => void run(async () => {
              const result = await changeThreads([t.id], { mark_read: true });
              if (result.error) throw new Error(result.error);
            }, "Marked as read")}>
            <IconCheck /> Mark as read
          </button>
        ) : t.preview_sender && (
          <button type="button" className="item" disabled={busy}
            onClick={() => void run(() => markUnread(t.id), archived ? "Marked as unread in Archive" : "Marked as unread")}>
            <IconUnread /> Mark as unread
          </button>
        )}
        <StarAction thread={t} disabled={busy} onClose={onClose} />
        <button type="button" className="item" disabled={busy} onClick={() => void run(
          () => updateThread(t.id, { muted: !t.muted }), t.muted ? "Notifications on" : "Thread muted",
          () => updateThread(t.id, { muted: t.muted }),
        )}>
          {t.muted ? <IconBell /> : <IconBellOff />} {t.muted ? "Unmute" : "Mute notifications"}
        </button>
        <button type="button" className="item" disabled={busy} onClick={() => void run(
          () => updateThread(t.id, { archived: !archived }), archived ? "Thread restored" : "Thread archived",
          () => updateThread(t.id, { archived }),
        )}>
          <IconArchive /> {archived ? "Unarchive" : "Archive"}
        </button>
        <button type="button" className="item" disabled={busy} onClick={() => setPanel("edit")}>
          <IconEdit /> Edit title and summary
        </button>
        <ThreadCopies thread={t} />
      </div>
      <hr />
      <button type="button" className="item danger" disabled={busy} onClick={() => setPanel("delete")}>
        <IconTrash /> Delete thread
      </button>
    </Sheet>
  );
}
