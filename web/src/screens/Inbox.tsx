import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar, ConfirmSheet, CopyButton, Link, Sheet } from "../components/Common";
import {
  IconArchive,
  IconBell,
  IconBellOff,
  IconBolt,
  IconCheck,
  IconChevron,
  IconClose,
  IconEdit,
  IconInbox,
  IconLink,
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
import { QuestionCard } from "../components/QuestionCard";
import { RenameSheet } from "../components/ThreadDetails";
import { TopBar } from "../components/TopBar";
import { DeviceTip, InboxWelcome } from "../components/InboxWelcome";
import { navigate } from "../lib/router";
import {
  bulkDeleteThreads,
  bulkUpdateThreads,
  deleteThread,
  toast,
  updatePreference,
  usePreference,
  updateThread,
  useStore,
} from "../lib/store";
import { compactTime, fullDateTime, serverNow, useNow } from "../lib/time";
import type { Thread } from "../lib/types";
import { liveRelay, SessionMark } from "../components/Session";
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
  relayBlocked,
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
  const counts = useStore((s) => s.counts);
  const inboxLoaded = useStore((s) => s.inboxLoaded);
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
  const [collapsedIds, setCollapsedIds] = useState<string[]>([]);
  const [showAllPending, setShowAllPending] = useState(false);
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const rowMenu = rowMenuId ? threads[rowMenuId] : undefined;
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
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

  const list = useMemo(() => {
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
    return orderHold.ids.flatMap((id) => byId.get(id) ?? []);
  }, [matches, view, term, searching, needsYou, now, live, older]);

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
  const doBulkArchive = async () => {
    const ids = archiving ? selectedIds.filter((id) => !threads[id]?.archived_at) : selectedIds;
    if (ids.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await bulkUpdateThreads(ids, { archived: archiving });
      const n = res.threads.length || ids.length;
      if (archiving) {
        toast(plural(n, "archived"), "info", {
          label: "Undo",
          onClick: () =>
            void bulkUpdateThreads(ids, { archived: false }).catch((e) =>
              toast(e instanceof Error ? e.message : "Could not undo", "error"),
            ),
        });
      } else {
        toast(plural(n, "unarchived"), "success");
      }
      setSelected(new Set());
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not update", "error");
    } finally {
      setBulkBusy(false);
    }
  };

  const doBulkMute = async () => {
    const ids = [...selected];
    if (ids.length === 0 || bulkBusy) return;
    const target = !allMuted;
    setBulkBusy(true);
    try {
      const res = await bulkUpdateThreads(ids, { muted: target });
      const n = res.threads.length || ids.length;
      toast(plural(n, target ? "muted" : "unmuted"), "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not update", "error");
    } finally {
      setBulkBusy(false);
    }
  };

  const doBulkMarkRead = async () => {
    const ids = [...selected];
    if (ids.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await bulkUpdateThreads(ids, { mark_read: true });
      const n = res.threads.length || ids.length;
      toast(plural(n, "marked read"), "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not update", "error");
    } finally {
      setBulkBusy(false);
    }
  };

  const doBulkDelete = async () => {
    const ids = [...selected];
    if (ids.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await bulkDeleteThreads(ids);
      const n = res.deleted.length || ids.length;
      const gone = new Set(ids);
      const remaining = list.filter((t) => !gone.has(t.id));
      setSelected(new Set());
      setConfirmBulkDelete(false);
      // Nothing left to act on: leave select mode instead of an empty bar.
      if (remaining.length === 0) setSelectMode(false);
      toast(plural(n, "deleted"));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not delete", "error");
    } finally {
      setBulkBusy(false);
    }
  };

  const summary = useMemo(() => {
    const parts: string[] = [];
    // The same source as the "Needs you" section below, so the two agree.
    if (pending.length > 0)
      parts.push(
        `${pending.length} need${pending.length === 1 ? "s" : ""} you`,
      );
    if (counts.unread_threads > 0)
      parts.push(`${counts.unread_threads} unread`);
    // Working means working: an agent waiting on the user is not counted.
    const working = all.filter((t) => !t.archived_at && isWorking(t, now)).length;
    if (working > 0) parts.push(`${working} working`);
    return parts.join(" · ");
  }, [counts, pending, all, now]);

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

  // Keep drafts mounted while folded. A new question always opens the section.
  const collapsedQuestions = pending.every((q) => collapsedIds.includes(q.id));
  const showThreads = !needsYou || list.length > 0;
  const visiblePending = showAllPending ? pending : pending.slice(0, 2);

  return (
    <div className={`page inbox${pending.length > 0 && showThreads ? " with-questions" : ""}`}>
      <TopBar
        big
        title={<><img src="/icons/icon-192.png" width="28" height="28" alt="" />Finalechat</>}
        subtitle={
          summary &&
          !(inboxLoaded && tab === "active" && list.length === 0 && !searching)
            ? summary
            : undefined
        }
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
              <span className="dot" />
              {remote.saving ? "Saving…" : remote.on ? "Remote on" : "Remote off"}
            </button>
            {start && (
              <button type="button" className="icon-btn new-session" aria-label="New session" title="Start a new agent session" onClick={() => navigate(start)}>
                <IconPlus />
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
              <h2>
                <button
                  type="button"
                  className="questions-toggle"
                  aria-expanded={!collapsedQuestions}
                  aria-controls="inbox-questions"
                  onClick={() => setCollapsedIds(collapsedQuestions ? [] : pending.map((q) => q.id))}
                >
                  <IconQuestion aria-hidden />
                  Needs you <span className="count">{pending.length}</span>
                  <IconChevron aria-hidden className="disclosure" />
                </button>
              </h2>
              <div id="inbox-questions" className="thread-list cards" hidden={collapsedQuestions}>
                {visiblePending.map((q) => (
                  <QuestionCard key={q.id} q={q} showThread showAgent={showAgent} />
                ))}
                {pending.length > 2 && (
                  <button
                    type="button"
                    className="btn block"
                    onClick={() => setShowAllPending((v) => !v)}
                  >
                    {showAllPending
                      ? "Show fewer"
                      : `${pending.length - 2} more question${pending.length - 2 === 1 ? "" : "s"}`}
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
              {!needsYou && (
                <div className="inbox-tools">
                  <div className="search">
                    <IconSearch aria-hidden />
                    <input
                      ref={searchInput}
                      type="search"
                      aria-keyshortcuts="Control+k Meta+k"
                      onKeyDown={(e) => {
                        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          if (query) setQuery("");
                          else e.currentTarget.blur();
                        }
                      }}
                      aria-label="Search threads"
                      placeholder="Search threads"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    {query ? (
                      <button type="button" aria-label="Clear search" onClick={() => {
                        setQuery("");
                        searchInput.current?.focus();
                      }}><IconClose aria-hidden /></button>
                    ) : (
                      <kbd aria-hidden>{/Mac/.test(navigator.platform) ? "⌘ K" : "Ctrl K"}</kbd>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`btn small select-toggle ${selectMode ? "primary" : ""}`}
                    aria-pressed={selectMode}
                    aria-label={selectMode ? "Done selecting" : "Select threads"}
                    title={selectMode ? undefined : "Select threads"}
                    disabled={!selectMode && !list.length}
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
              {searching && (
                <div className="search-results" role="status">
                  <span>
                    {list.length} {list.length === 1 ? "match" : "matches"}
                    {status && ` · ${status}`}
                  </span>
                  {view !== "all" && matches.length > list.length && !selectMode && (
                    <button type="button" onClick={() => switchView("all")}>Show all {matches.length}</button>
                  )}
                </div>
              )}
              {!inboxLoaded || (searching && !searchDone && !list.length) || (archivePending && !list.length) ? (
                <div className="thread-list">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="skeleton" style={{ height: 84 }} />
                  ))}
                </div>
              ) : view === "all" && !all.length && !pending.length && !searching && !fromSnapshot ? (
                <InboxWelcome start={start} />
              ) : list.length === 0 ? (
                pageFailed || loadingPage ? null : more ? (
                  <p className="page-hint">No matches in the threads loaded so far.</p>
                ) : <EmptyThreads view={view} searching={searching} />
              ) : (
                <div
                  className={`thread-list grouped ${fromSnapshot ? "stale" : ""}`}
                >
                  {list.map((t, i) => (
                    <ThreadRow
                      key={t.id}
                      t={t}
                      match={match}
                      showAgent={showAgent}
                      returned={returned === t.id}
                      onMenu={() => setRowMenuId(t.id)}
                      selectMode={selectMode}
                      selected={selected.has(t.id)}
                      onToggleSelect={(e) =>
                        toggleSelectRange(
                          t.id,
                          i,
                          !!(e && (e as { shiftKey?: boolean }).shiftKey),
                          list.map((x) => x.id),
                        )
                      }
                      onEnterSelect={() => enterSelect(t.id)}
                    />
                  ))}
                </div>
              )}
              {inboxLoaded && (more || pageFailed || loadingPage) && (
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
            <span aria-live="polite">
              {selectedIds.length === 0
                ? "Nothing selected"
                : `${selectedIds.length} selected`}
            </span>
            {selectedIds.length === 0 ? (
              <button
                type="button"
                className="btn primary small"
                disabled={bulkBusy}
                aria-disabled={bulkBusy}
                onClick={() => setSelected(new Set(list.map((t) => t.id)))}
              >
                Select all visible
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn ghost small"
                  disabled={bulkBusy}
                  aria-disabled={bulkBusy}
                  onClick={() => setSelected(new Set(list.map((t) => t.id)))}
                >
                  Select all visible
                </button>
                <button
                  type="button"
                  className="btn ghost small"
                  disabled={bulkBusy}
                  aria-disabled={bulkBusy}
                  onClick={() => setSelected(new Set())}
                >
                  Clear
                </button>
              </>
            )}
          </div>
          <div className="bulk-actions">
            <button
              type="button"
              className="btn small"
              disabled={selectedIds.length === 0 || bulkBusy}
              aria-disabled={selectedIds.length === 0 || bulkBusy}
              onClick={() => void doBulkArchive()}
            >
              <IconArchive />
              {bulkBusy ? "Working…" : archiving ? "Archive" : "Unarchive"}
            </button>
            <button
              type="button"
              className="btn small"
              disabled={selectedIds.length === 0 || bulkBusy}
              aria-disabled={selectedIds.length === 0 || bulkBusy}
              onClick={() => void doBulkMute()}
            >
              {allMuted ? <IconBell /> : <IconBellOff />}
              {allMuted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              className="btn small"
              disabled={selectedIds.length === 0 || bulkBusy}
              aria-disabled={selectedIds.length === 0 || bulkBusy}
              onClick={() => void doBulkMarkRead()}
            >
              <IconCheck />
              Mark read
            </button>
            <button
              type="button"
              className="btn small danger"
              disabled={selectedIds.length === 0 || bulkBusy}
              aria-disabled={selectedIds.length === 0 || bulkBusy}
              onClick={() => setConfirmBulkDelete(true)}
            >
              <IconTrash />
              Delete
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
          onConfirm={() => void doBulkDelete()}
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
  match,
  showAgent,
  returned,
  onMenu,
  selectMode,
  selected,
  onToggleSelect,
  onEnterSelect,
}: {
  t: Thread;
  match: RegExp | null;
  showAgent: boolean;
  returned: boolean;
  onMenu: () => void;
  selectMode?: boolean;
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
  const draft = useStore((s) => s.drafts[t.id]);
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

  const highlight = (text: string) => {
    const found = match?.exec(text);
    if (!found) return text;
    return <>{text.slice(0, found.index)}<mark>{found[0]}</mark>{text.slice(found.index + found[0].length)}</>;
  };
  const preview = (
    <>
      {t.preview_sender === "user" && <span dir="ltr" className="who">You: </span>}
      {t.preview_sender === "question" && <span dir="ltr" className="asked">Asked: </span>}
      {highlight(t.preview)}
    </>
  );
  // The line for what is happening now. With no summary the newest message
  // stands in for it above, so it is not repeated here.
  let foot: React.ReactNode = null;
  if (needs && summary) {
    foot = (
      <span className="foot-text needs">
        <span className="asked">
          {t.pending_questions > 1 ? `${t.pending_questions} questions` : "Asked"}
          {t.preview_sender === "question" && t.preview ? ": " : ""}
        </span>
        {t.preview_sender === "question" ? t.preview : ""}
      </span>
    );
  } else if (activity && !needs) {
    foot = (
      <>
        <span className={`foot-text live ${activity.kind}${blocked ? " blocked" : ""}`}>
          <span className="live-dot" aria-hidden />
          <span className="live-text">{activity.text}</span>
        </span>
        <span className="foot-time" title={blocked ? "How long it has been waiting" : "How long the agent has been busy"}>
          {busyFor(activity.since, now)}
        </span>
      </>
    );
  } else if (unread && summary && t.preview) {
    foot = <span className="foot-text new">{preview}</span>;
  }

  const title = threadTitle(t);
  const className = `thread-row ${state} ${unread ? "unread" : ""} ${returned ? "returned" : ""}`;
  const content = (
    <div className="thread-main">
      <div className="thread-head">
        <span dir="auto" className="thread-title">{highlight(threadTitle(t))}</span>
        {showAgent && t.title && t.agent && (
          <span className="thread-agent">{highlight(t.agent)}</span>
        )}
        <span className="thread-side">
          {session && <SessionMark relay={relayed} stopping={stopping} />}
          {match && t.archived_at && (
            <span className="pill muted">Archived</span>
          )}
          {t.muted && <IconBellOff className="muted-icon" aria-label="Muted" />}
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
      <div dir="auto" className={`thread-summary ${summary ? "" : "is-preview"}`}>
        {summary ? (
          highlight(summary)
        ) : t.preview ? (
          preview
        ) : (
          <em>No messages yet</em>
        )}
      </div>
      {match && !match.test(threadTitle(t)) && !match.test(summary) && (
        <div className="thread-match">
          {summary && match.test(t.preview) && !unread && !needs ? preview :
            !showAgent && match.test(t.agent) ? highlight(t.agent) :
              t.external_id && match.test(t.external_id) ? highlight(t.external_id) : null}
        </div>
      )}
      {(foot || draft) && (
        <div className="thread-foot">
          {draft && <span className="draft-tag">Draft</span>}
          {foot ?? <span dir="auto" className="foot-text draft">{draft}</span>}
        </div>
      )}
    </div>
  );
  if (selectMode) {
    return (
      <label {...presses} className={`${className} selecting ${selected ? "selected" : ""}`}>
        <span className="select-hit">
          <input type="checkbox" className="select-box" aria-label={`Select ${title}`} checked={!!selected}
            onChange={e => onToggleSelect?.({ shiftKey: (e.nativeEvent as MouseEvent).shiftKey })} />
        </span>
        {content}
      </label>
    );
  }
  return (
    <div className="thread-entry">
      <Link {...presses} href={`/t/${t.id}`} data-scroll-anchor={`/t/${t.id}`} className={className}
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
    <Sheet onClose={onClose} label="Thread actions" className="row-actions">
      <div className="sheet-title">
        <Avatar name={t.agent || title} small />
        <span dir="auto">{title}</span>
        <button type="button" className="icon-btn" aria-label="Close thread actions" onClick={onClose}><IconClose /></button>
      </div>
      {error && <p role="alert">{error}</p>}
      {t.unread_count > 0 && (
        <button type="button" className="item" disabled={busy}
          onClick={() => void run(() => bulkUpdateThreads([t.id], { mark_read: true }), "Marked as read")}>
          <IconCheck /> Mark as read
        </button>
      )}
      <button type="button" className="item" disabled={busy} onClick={() => setPanel("edit")}>
        <IconEdit /> Edit title and summary
      </button>
      <CopyButton className="item" icon={<IconLink />} text={location.origin + "/t/" + encodeURIComponent(t.id)} label="Copy thread link" showLabel />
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
      <hr />
      <button type="button" className="item danger" disabled={busy} onClick={() => setPanel("delete")}>
        <IconTrash /> Delete thread
      </button>
    </Sheet>
  );
}

function EmptyThreads({
  view,
  searching,
}: {
  view: InboxView;
  searching: boolean;
}) {
  const [title, body] = searching
    ? ["No matches", "Try a different search."]
    : view === "archived"
      ? ["Nothing archived", "Archived threads will show up here."]
      : view === "unread"
        ? ["Nothing unread", "You have read everything your agents sent."]
        : view === "working"
          ? ["Nothing working", "No agent is in the middle of something right now."]
          : view === "live"
            ? ["No active sessions", "Sessions your agents are running right now show up here."]
            : [
              "No threads yet",
              "When an agent posts its first message, a thread appears here and your phone can buzz.",
            ];
  return (
    <div className="empty">
      <div className="glyph">
        <IconInbox />
      </div>
      <h2>{title}</h2>
      <p>{body}</p>
    </div>
  );
}
