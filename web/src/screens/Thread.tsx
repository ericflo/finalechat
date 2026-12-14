import { type ReactNode, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { centerPassage, revealPassage } from "../lib/passage";
import { passageFor } from "../lib/searchMemory";
import { useSearchPattern } from "../lib/useSearchPattern";
import { ActiveComposer, type ComposerHandle } from "../components/ActiveComposer";
import { OriginalMessage } from "../components/OriginalMessage";
import { MessageBody } from "../components/MessageBody";
import { MessageActionProvider, MessageActionSheet, MessageFooter, type MessageMenu } from "../components/MessageActions";
import { useMarkdownActions } from "../components/MarkdownActions";
import { CodeReader, countLines } from "../components/CodeReader";
import { FindButton } from "../components/FindButton";
import { PromptNavigation } from "../components/PromptNavigation";
import { useReadingLayout } from "../components/useReadingLayout";
import { ReadingControls } from "../components/ReadingControls";
import { ThreadOptions } from "../components/ThreadOptions";
import { ThreadStar } from "../components/ThreadStar";
import { useReplyKeys } from "../lib/replyKeys";
import { ReplyFailure } from "../components/ReplyFailure";
import { quotePrefix, replySummary, retryState, type LinkedQuote, type ReplyAttempt } from "../lib/reply";
import { ReplyExtras } from "../components/ReplyExtras";
import { AttachmentList, ImageViewer } from "../components/Attachments";
import { CompareButton } from "../components/FilePair";
import { Avatar, ConfirmSheet, CopyButton, Sheet, sheetsOpen } from "../components/Common";
import { IconAttach, IconBellOff, IconBolt, IconChevron, IconClock, IconClose, IconDown, IconFolder, IconMaximize, IconMore, IconRefresh, IconSend, IconSettings, IconStop, IconTerminal, IconTrash, IconUndo } from "../components/Icons";
import { NotifyBell, RelayBadge, RelaySheet, agentName, relayAgent, relayHost, relayReceipts, threadRelay } from "../components/Relay";
import { addUpload, removeUploads, useDraftUploads } from "../lib/uploads";
import { formatElapsed, useElapsed, useLiveActivity } from "../lib/activity";
import { QuestionCard } from "../components/QuestionCard";
import { ThreadLoading, ThreadRecovery, ThreadRefresh } from "../components/ThreadLoading";
import { TopBar } from "../components/TopBar";
import { renderMarkdown, renderText } from "../lib/markdown";
import { isBriefReport, reportDuration, reportMidTurn, reportPart, reportPreview, reportText } from "../lib/reports";
import { capturePlace, readingPosition, restorePlace } from "../lib/threadPlace";
import { focusVisibleMessage, moveMessageAction } from "../lib/messageNavigation";
import { quoteLine } from "../lib/messageQuote";
import { goBack, historyEntryKey, match as matchPath, navigate } from "../lib/router";
import { AlreadyPostedError, confirmReply, deleteThread, editReply, emptyReply, getState, loadOlderMessages, loadThread, markRead, refreshThread, retryRelayMessage, saveReplyText, sendMessage, setCurrentThread, toast, useStore, type ThreadLoad } from "../lib/store";
import { compareTimestamps, dayLabel, sameDay } from "../lib/time";
import type { MessageRouting } from "../lib/clientCaps";
import type { Activity, Attachment, EagentDelivery, EagentRoute, Message, Question, RelayReceipt, Thread, ThreadRelay } from "../lib/types";
import { ThreadSettingsPanel } from "../components/ThreadSettings";
import { SessionMark, StopSessionSheet } from "../components/Session";
import { ThreadArtifacts } from "./Artifacts";
import { useGrowingTextarea } from "../lib/useGrowingTextarea";
import { relayBlocked, replySource, sessionProject } from "../lib/inbox";
import { useWideLayout } from "../lib/useWideLayout";
import { useChatLayout } from "../lib/appearance";
import "./transcript.css";
import { useLinkedQuestion } from "../components/LinkedQuestion";
import { LinkedMessage, locateMessage, messagePath, useLinkedMessage } from "../components/LinkedMessage";
import { BylineFields, overviewFields, RenameSheet, ThreadDetails, ThreadOverview } from "../components/ThreadDetails";
import { ThreadFiles } from "../components/ThreadFiles";
import { ReplyEditor, type SelectionRange } from "../components/ReplyEditor";
import { ThreadSwitcher } from "../components/ThreadSidebar";
import { QuestionHistory } from "../components/QuestionHistory";
import { focusQuestion, PendingQuestions } from "../components/PendingQuestions";
import { ThreadIndex, readingDay } from "../components/ThreadIndex";
import { ThreadJump } from "../components/ThreadJump";
import { SwipeBack } from "../components/SwipeBack";
import { SwipeReply } from "../components/SwipeReply";
import { ThreadSearch, type ThreadItem as Item } from "../components/ThreadSearch";

const itemKey = (it: Item) => (it.kind === "message" ? it.m.id : it.q.id);

function groupedWith(a: Item | undefined, b: Item | undefined): boolean {
  if (!a || !b || a.kind !== "message" || b.kind !== "message") return false;
  if (a.m.sender !== b.m.sender || (a.m.origin || "") !== (b.m.origin || "")) return false;
  if (relayKind(a.m) !== relayKind(b.m)) return false;
  if (!sameDay(a.at, b.at)) return false;
  return Math.abs(new Date(b.at).getTime() - new Date(a.at).getTime()) < 3 * 60 * 1000;
}

// Only plain updates from the same agent can share a byline. Keep the
// boundaries for completed turns, files, multipart and important reports.
function progressAuthor(item: Item): string | undefined {
  if (item.kind !== "message") return;
  const m = item.m;
  if (relayKind(m) !== "report" || !reportMidTurn(m.meta) || reportPart(m.meta) ||
      m.meta.interrupted || m.importance === "important" || m.attachments?.length) return;
  return metaText(m.meta.agent) || metaText(m.meta.relay) || undefined;
}

export function ThreadScreen({ id, showList, highlightQuestion, highlightMessage = null, settingsOpen = false, backTo = "/" }: { id: string; showList?: ReactNode; backTo?: "/" | "/saved" | "/search" | "/board"; highlightQuestion: string | null; highlightMessage?: string | null; settingsOpen?: boolean }) {
  const thread = useStore((s) => s.threads[id]);
  const messages = useStore((s) => s.messages[id]);
  const recentQuestions = useStore((s) => s.threadQuestions[id]);
  const loaded = useStore((s) => s.threadLoaded[id]);
  const hasOlder = useStore((s) => s.hasOlder[id]);
  const error = useStore((s) => s.threadError[id]);
  const boundary = useStore(s => s.readBoundary?.thread === id ? s.readBoundary : null);
  const unreadMarker = boundary?.after;
  const { questions, notice: questionNotice } = useLinkedQuestion(id, loaded && boundary ? highlightQuestion : null, recentQuestions);
  const [load, setLoad] = useState<ThreadLoad | null>(null);
  const [menu, setMenu] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const optionsButton = useRef<HTMLButtonElement>(null);
  const [switching, setSwitching] = useState<"keyboard" | "pointer" | null>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const [original, setOriginal] = useState<LinkedQuote | null>(null);
  const [jumpedTo, setJumpedTo] = useState<string>();
  const [index, setIndex] = useState<{ at: string; row?: string; days: boolean } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyQuestion, setHistoryQuestion] = useState<string | null>(null);
  const attached = useMemo(() => messages?.some(m => m.attachments?.length), [messages]);
  const hasFiles = useStore(s => s.attachmentsEnabled) || attached;
  const [relayMenu, setRelayMenu] = useState(false);
  const [stopOpen, setStopOpen] = useState<false | "stop" | "archive">(false);
  const [details, setDetails] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [viewing, setViewing] = useState<{ items: Attachment[]; index: number } | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [unreadError, setUnreadError] = useState(false);
  const [messageMenu, setMessageMenu] = useState<MessageMenu | null>(null);
  const closeMessageMenu = useCallback(() => setMessageMenu(null), []);
  const [searchThread, setSearchThread] = useState<string | null>(null);
  const [match, setMatch] = useState<string | null>(null);
  const finding = searchThread === id;
  const findButton = useRef<HTMLButtonElement>(null);
  const closeFind = () => {
    setMatch(null);
    setSearchThread(null);
    findButton.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.shiftKey) return;
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        if (e.repeat || sheetsOpen || document.querySelector('dialog[open], [role="dialog"], [role="menu"], .sidebar-preview, .inbox-preview')) return;
        const target = e.target;
        if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [role=textbox], [role=combobox]"))) return;
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setSwitching("keyboard");
        } else if (listRef.current && focusVisibleMessage(listRef.current)) e.preventDefault();
        return;
      }
      if (e.altKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return;
      if (sheetsOpen || document.querySelector('dialog[open], [role="dialog"]') || !findButton.current) return;
      e.preventDefault();
      setAdjusting(false);
      if (!finding) setSearchThread(id);
      else {
        const input = document.querySelector<HTMLInputElement>(".thread-find input");
        input?.focus();
        input?.select();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [id, finding]);
  const [hasArtifacts, setHasArtifacts] = useState(false);
  const markdown = useMarkdownActions();
  const focusedMessage = useLinkedMessage(id, highlightMessage);
  const linkedEntry = highlightMessage ? historyEntryKey() : null;
  const hint = linkedEntry ? passageFor(linkedEntry) : undefined;
  const passage = useSearchPattern(hint?.query ?? "");
  const listRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const dividerRef = useRef<HTMLDivElement>(null);
  // The thread is keyed by id. A fresh visit, including a notification or
  // a link from Saved, has its own starting point.
  const [{ reading, catchUp }] = useState(() => {
    const linked = !!(highlightMessage || highlightQuestion);
    const reading = loaded && !linked ? readingPosition(historyEntryKey(), id) : null;
    return { reading, catchUp: !!reading || (loaded && linked) };
  });
  const [atBottom, setAtBottom] = useState(true);
  const [unseen, setUnseen] = useState<ReadonlySet<string> | null>(null);
  // Live mirror of atBottom for layout effects whose deps cannot include it
  // (re-running the scroll effect on every scroll update would fight the reader).
  const atBottomRef = useRef(true);
  const cachedTop = useRef<number | null>(null);
  const pendingPassage = useRef<Range | null>(null);
  const previousItems = useRef<Item[]>([]);
  // Keyed to the oldest message, not the oldest item: an old question can
  // sit above the first loaded message and would otherwise hold the key.
  const restore = useRef<{ height: number; top: number; head: string | null; revealUnread: boolean; pinned: ReturnType<typeof capturePlace> } | null>(null);
  // Set by the composer before a send: your own message always comes into
  // view, however far up you had scrolled.
  const justSent = useRef(false);
  const initialised = useRef<string | null>(null);
  const activity = useLiveActivity(thread?.activity);
  const relay = threadRelay(thread);
  const pending = useMemo(() => questions?.filter(q => q.status === "pending"), [questions]);
  // The agent session behind this thread, while it runs, and its stop when
  // the agent offers one.
  const session = useStore((s) => s.live[id]);
  // A stop already on its way is not offered again, so the menus hold still
  // while the agent answers.
  const stopping = useStore((s) => !!s.stopping[id]);
  const stoppable = session?.stop && !stopping ? session : null;
  const receipts = relayReceipts(thread);
  const retried = useMemo(() => {
    const ids = new Set<string>();
    for (const m of messages ?? []) {
      const original = m.meta["finalechat.retry_of"];
      if (m.sender === "user" && m.origin === "session" && typeof original === "string") ids.add(original);
    }
    return ids;
  }, [messages]);
  const transcriptAgent = useChatLayout() === "Transcript" ? thread?.agent || "Agent" : undefined;
  const relayName = relay ? relayAgent(relay) : "";
  // Who runs the session and relays to that agent, by the thread's own name for it.
  const host = relayHost(thread);
  // Reply inserts a quote without losing the current draft.
  // A standalone thread has no sidebar or pinned reader to share with.
  const localComposer = useRef<ComposerHandle | null>(null);
  const composer = useContext(ActiveComposer) ?? localComposer;

  useLayoutEffect(() => {
    if (loaded && focusedMessage) {
      const node = document.getElementById(`message-${focusedMessage.id}`);
      if (!node) return;
      // A pending refresh may finish before the next scroll event. Its
      // cached offset predates this jump and must not undo it.
      cachedTop.current = null;
      locateMessage(node);
      atBottomRef.current = false;
      setAtBottom(false);
      if (!passage) return;
      // A folded report first expands in its own layout effect. Measure
      // the passage after that commit, before the next frame is painted.
      let hit: ReturnType<typeof revealPassage>;
      const frame = requestAnimationFrame(() => {
        if (!node.isConnected) return;
        hit = revealPassage(node, passage, "linked-hit", hint?.occurrence);
        if (hit && getState().readBoundary?.thread !== id) pendingPassage.current = hit.range;
      });
      return () => {
        cancelAnimationFrame(frame);
        pendingPassage.current = null;
        hit?.clear();
      };
    }
  }, [id, loaded, focusedMessage, linkedEntry, passage, hint?.occurrence]);

  // A late refresh can add and remove a status row. Only keep a search
  // hit centered until the reader takes control of the transcript.
  useLayoutEffect(() => {
    if (!passage || !focusedMessage || boundary) return;
    const controller = new AbortController();
    const cancel = () => { pendingPassage.current = null; };
    for (const type of ["pointerdown", "wheel", "keydown", "touchstart"]) {
      window.addEventListener(type, cancel, { capture: true, passive: true, signal: controller.signal });
    }
    return () => controller.abort();
  }, [passage, focusedMessage, boundary]);

  useEffect(() => {
    setCurrentThread(id);
    // Catch up from the cached tail. Replacing the transcript with just
    // the newest page would throw away the reader's earlier pages, even
    // while following a saved message in this same thread.
    if (catchUp) {
      void refreshThread(id).then(setLoad);
      return () => setCurrentThread(null);
    }
    setLoad(null);
    initialised.current = null;
    setUnseen(null);
    setAtBottom(true);
    atBottomRef.current = true;
    justSent.current = false;
    void loadThread(id).then(setLoad);
    return () => setCurrentThread(null);
  }, [id, catchUp]);

  const retry = useCallback(() => {
    setLoad(null);
    void (loaded ? refreshThread(id) : loadThread(id)).then(setLoad);
  }, [id, loaded]);

  // Mark as read when viewing and new agent messages arrive while visible.
  useEffect(() => {
    // The unread write can echo over the live stream before Back leaves
    // the thread. Don't acknowledge those messages again while choosing.
    if (!thread || !loaded || !boundary || messageMenu) return;
    // During a Back transition the old screen can remain mounted after
    // the browser has already switched to the inbox.
    if (matchPath("/t/:id", location.pathname)?.id !== id) return;
    if (thread.unread_count > 0 && document.visibilityState === "visible") void markRead(id);
  }, [id, thread, loaded, boundary, messageMenu]);

  // Questions that belong to history not loaded yet but stay in view
  // (pending, or opened from elsewhere), so answering one does not make it
  // vanish. Cleared per thread.
  const heldIds = useRef<{ thread: string; ids: Set<string> }>({ thread: id, ids: new Set() });
  if (heldIds.current.thread !== id) heldIds.current = { thread: id, ids: new Set() };

  const { items, held } = useMemo(() => {
    const out: Item[] = [];
    const held: Question[] = [];
    // The answer to a question is shown on its card; the transcript copy the
    // server keeps for agents would only repeat it here. An answer row whose
    // question was not answered here (an agent mirroring a decision made in
    // its terminal after withdrawing the card) is a reply worth seeing.
    const answered = new Set((questions ?? []).filter((q) => q.status === "answered").map((q) => q.id));
    for (const m of messages ?? []) {
      const folded = m.meta.kind === "answer" && typeof m.meta.question_id === "string" && answered.has(m.meta.question_id);
      if (!folded) out.push({ kind: "message", at: m.created_at, m });
    }
    // Messages arrive a page at a time, questions all at once. A question
    // older than the oldest loaded message belongs to a page not loaded yet:
    // sorted into the transcript it would sit above every page "Load earlier"
    // brings in, and the top would never change. It waits for its page. One
    // that still needs an answer, or was opened from elsewhere, stays in view
    // above the button instead.
    const oldest = hasOlder ? messages?.[0]?.created_at : undefined;
    for (const q of questions ?? []) {
      if (oldest !== undefined && compareTimestamps(q.created_at, oldest) < 0) {
        const ids = heldIds.current.ids;
        if (q.status === "pending" || q.id === highlightQuestion) ids.add(q.id);
        if (ids.has(q.id) || q.id === historyQuestion) held.push(q);
        continue;
      }
      out.push({ kind: "question", at: q.created_at, q });
    }
    out.sort((a, b) => compareTimestamps(a.at, b.at));
    held.sort((a, b) => compareTimestamps(a.created_at, b.created_at));
    return { items: out, held };
  }, [messages, questions, hasOlder, highlightQuestion, historyQuestion]);

  // Where the "New" divider goes: before the first agent item after last_read_at.
  const newIndex = useMemo(() => {
    if (!unreadMarker) return -1;
    return items.findIndex((it) => compareTimestamps(it.at, unreadMarker) > 0 && (it.kind === "question" || it.m.sender !== "user"));
  }, [items, unreadMarker]);

  // The server counts agent and system messages. Mirrored user rows,
  // questions and later arrivals must not hide the earlier-page action.
  const earlierUnread = useMemo(() => {
    if (!hasOlder || !messages?.length || !boundary?.after || compareTimestamps(messages[0]!.created_at, boundary.after) <= 0) return 0;
    const visible = messages.reduce((n, m) => n + Number(m.sender !== "user" && compareTimestamps(m.created_at, boundary.through) <= 0), 0);
    return Math.max(0, boundary.count - visible);
  }, [messages, hasOlder, boundary]);
  const moreUnread = earlierUnread > 0 && newIndex >= 0;

  const revealDivider = (focus = false) => {
    const divider = dividerRef.current;
    if (!divider) return;
    // A summary or pending question can change the header on this frame.
    const header = document.querySelector(".thread-page .topbar")?.getBoundingClientRect().height ?? 0;
    window.scrollBy(0, divider.getBoundingClientRect().top - header - 12);
    if (focus) (divider.querySelector("button") ?? divider).focus({ preventScroll: true });
  };

  // The document, not the sentinel: the sticky composer sits in flow after
  // the list, so the true bottom leaves the last bubble clear of it.
  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = document.scrollingElement;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  useReadingLayout(listRef, !!loaded, atBottomRef, scrollToBottom);

  const onScroll = useCallback(() => {
    const el = document.scrollingElement;
    // A sheet pins the body; the scroll it causes is not the reader moving.
    if (!el || sheetsOpen > 0) return;
    // When a phone lays the page out taller than the screen (a zoomed-out
    // page), scrollTop stops short of scrollHeight - clientHeight; measure
    // against the taller of the two so the true bottom still counts.
    const distance = el.scrollHeight - el.scrollTop - Math.max(el.clientHeight, window.innerHeight);
    const nearBottom = distance < 80;
    // A delayed history page should not pull someone back after they
    // moved away from the divider or chose Latest.
    const pending = restore.current;
    if (pending && !pending.pinned && Math.abs(pending.top - el.scrollTop) > 2) {
      pending.revealUnread = false;
      pending.top = el.scrollTop;
    }
    atBottomRef.current = nearBottom;
    setAtBottom(nearBottom);
    if (nearBottom) setUnseen(null);
    // If the reader starts browsing a cached transcript during a slow
    // refresh, incoming rows should use the same controls as live updates.
    if (loaded && !boundary) {
      cachedTop.current = nearBottom ? null : el.scrollTop;
      if (!nearBottom) initialised.current = id;
    }
  }, [id, loaded, boundary]);

  // Scroll management: stick to the bottom for appended items, hold the
  // anchor for prepended history, and never move on a shrink. A send always
  // wins: your own message comes into view however far up you had scrolled.
  useLayoutEffect(() => {
    if (!loaded) return;
    const el = document.scrollingElement;
    const head = messages?.[0]?.id ?? null;
    // Removing the temporary refresh strip moves both the header edge
    // and transcript up. Keep their relative offset even if the browser
    // would anchor the text to its previous screen pixel.
    if (boundary) {
      const range = pendingPassage.current;
      if (!sheetsOpen && range?.getClientRects().length) centerPassage(range.getBoundingClientRect());
      else if (!sheetsOpen && cachedTop.current !== null) window.scrollTo({ top: cachedTop.current, behavior: "instant" });
      pendingPassage.current = null;
      cachedTop.current = null;
    }
    const before = previousItems.current;
    previousItems.current = items;
    if (initialised.current !== id) {
      // Cached rows and stream events can paint before the opening page.
      // Leave the initial jump available for its actual unread boundary.
      if (boundary || catchUp) initialised.current = id;
      if (highlightQuestion || highlightMessage) return; // the selected item scrolls itself into view
      if (reading && listRef.current && restorePlace(listRef.current, reading.place)) {
        atBottomRef.current = false;
        setAtBottom(false);
        const end = items.findIndex(it => itemKey(it) === reading.end);
        if (end >= 0 && end < items.length - 1) setUnseen(new Set(items.slice(end + 1).map(itemKey)));
        return;
      }
      if (newIndex >= 0 && dividerRef.current) {
        revealDivider();
        // Live activity also scrolls in a layout effect, before the browser
        // dispatches a scroll event. Don't let it skip the unread batch.
        onScroll();
      } else scrollToBottom();
      return;
    }
    // The tail also changes on deletion. Count only genuinely new rows
    // after the previous end, including a catch-up that also removes rows.
    const previousEnd = before.at(-1);
    const tail = items.at(-1);
    let appended: string[] = [];
    if (tail && (!previousEnd || itemKey(tail) !== itemKey(previousEnd))) {
      const known = new Set(before.map(itemKey));
      appended = items.filter(it => (!previousEnd || it.at >= previousEnd.at) && !known.has(itemKey(it))).map(itemKey);
    }
    const anchor = restore.current;
    const prepended = anchor && head !== anchor.head;
    if (prepended) restore.current = null;
    if (appended.length && (justSent.current || (!prepended && atBottomRef.current))) {
      justSent.current = false;
      scrollToBottom();
      atBottomRef.current = true;
      setAtBottom(true);
      setUnseen(null);
      return;
    }
    if (prepended && el) {
      // The day picker holds the body still and restores on close. If
      // it closed before the request finished, restore here instead.
      if (anchor.revealUnread && !sheetsOpen && dividerRef.current) {
        revealDivider(true);
      } else if (anchor.pinned) {
        if (!sheetsOpen && listRef.current) restorePlace(listRef.current, anchor.pinned);
      } else el.scrollTop = anchor.top + (el.scrollHeight - anchor.height);
    }
    if (appended.length) setUnseen(ids => new Set([...(ids ?? []), ...appended]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, loaded, id, boundary]);

  const canJump = loaded && !!items.length && (hasOlder || !sameDay(items[0]!.at, items[items.length - 1]!.at) ||
    items.some(it => it.kind === "message" && (it.m.sender === "user" || it.m.meta.kind === "relay_report" || it.m.importance === "important")));
  const jumpToMessage = useCallback((messageId: string) => {
    const list = listRef.current;
    if (!list || !document.getElementById("message-" + messageId)) return;
    flushSync(() => setJumpedTo(messageId));
    restorePlace(list, [{ key: "message-" + messageId, offset: 12 }], true);
  }, []);
  const openIndex = (date?: string) => {
    const list = listRef.current;
    if (!list || !items.length) return;
    const row = capturePlace(list)?.[0]?.key;
    setJumpedTo(undefined);
    setIndex({ at: date ?? readingDay(list) ?? items[0]!.at, row, days: !!date });
  };
  const arrivals = useMemo(() => {
    if (!unseen) return null;
    // Use surviving transcript rows in reading order. A deletion during
    // catch-up can change both the count and the first destination.
    const rows = items.filter(it => unseen.has(itemKey(it)));
    const first = rows[0];
    return first ? { count: rows.length, first: first.kind + "-" + itemKey(first) } : null;
  }, [items, unseen]);

  // Keep the agent's status bubble in view while the user is at the bottom.
  useLayoutEffect(() => {
    if (activity && atBottomRef.current && initialised.current === id) scrollToBottom();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activity?.text, !!activity]);

  useEffect(() => {
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, [onScroll]);

  // A send always drops to the live end: jump there the moment the user
  // hits send (so it feels instant) and arm justSent so the message itself
  // lands in view when the round trip completes, however far up the reader
  // had scrolled. A failed send disarms without moving.
  const handleSending = useCallback((sending: boolean) => {
    if (sending) {
      justSent.current = true;
      atBottomRef.current = true;
      setAtBottom(true);
      setUnseen(null);
      scrollToBottom();
    } else {
      justSent.current = false;
    }
  }, [scrollToBottom]);

  // Both the controls sheet and bell can request a notification. Keep
  // their state together while the host acknowledges it, even if opening
  // the keyboard moves the bell between the overview and title.
  const [notifyKey, setNotifyKey] = useState<string>();
  useEffect(() => setNotifyKey(undefined), [id, relay?.state, relay?.target, relay?.notify_done]);
  const controlRelay = relay && notifyKey ? { ...relay, notify_done: true } : relay;

  // Screen requests can come from the controls, the waiting line or Retry.
  // Acknowledge the post briefly. The snapshot itself arrives separately.
  const [screenRequest, setScreenRequest] = useState<{ key: string; sent: boolean }>();
  useEffect(() => setScreenRequest(undefined), [id, relay?.target, relay?.state]);
  useEffect(() => {
    if (!screenRequest?.sent) return;
    const timer = window.setTimeout(() => setScreenRequest(undefined), 3000);
    return () => window.clearTimeout(timer);
  }, [screenRequest]);

  // A relay command is an ordinary message. Reuse its key on a transport retry.
  const sendCommand = useCallback((text: string) => {
    const key = newKey();
    const attempt = async () => {
      if (text === "/notify-done") setNotifyKey(key);
      if (text === "/screen") setScreenRequest({ key, sent: false });
      handleSending(true);
      try {
        await sendMessage(id, text, [], key);
        if (text === "/screen") setScreenRequest(current => current?.key === key ? { key, sent: true } : current);
      } catch (e) {
        if (text === "/screen") setScreenRequest(current => current?.key === key ? undefined : current);
        if (text === "/notify-done") setNotifyKey(current => current === key ? undefined : current);
        handleSending(false);
        toast(e instanceof Error ? e.message : "Could not send", "error", { label: "Retry", onClick: () => void attempt() });
      }
    };
    void attempt();
  }, [id, handleSending]);
  const short = useWideLayout("short");
  const desktop = useWideLayout();
  const smallPhone = useWideLayout("smallPhone");
  const relayTarget = relay?.target || relay?.agent || relay?.name || "";
  const retryReceipt = useCallback((m: Message) => retryRelayMessage(m, relayTarget), [relayTarget]);
  const reuseText = useCallback((text: string) => composer.current?.reuse(text), [composer]);
  const quoteReply = useCallback((line: string, messageId: string) => composer.current?.quote(line, messageId), [composer]);
  const openViewer = useCallback((items: Attachment[], index: number) => setViewing({ items, index }), []);

  const imageSource = viewing && messages?.find(m => m.id === viewing.items[0]?.message_id && m.sender === "agent" && !m.deleted);
  const replyToImage = imageSource ? (line: string) => {
    // Release the modal's focus before asking the keyboard to come up.
    flushSync(() => setViewing(null));
    quoteReply(line, imageSource.id);
  } : undefined;

  const showInThread = (message: string) => {
    flushSync(() => {
      setOriginal(null);
      setFilesOpen(false);
      setJumpedTo(message);
    });
    if (finding) closeFind();
    // A visible message is already available offline. Older messages use
    // the same standalone view as a deep link from a notification.
    const node = document.getElementById(`message-${message}`);
    if (!node) {
      navigate(messagePath(id, message));
      return;
    }
    requestAnimationFrame(() => { if (node.isConnected) locateMessage(node); });
  };

  const loadOlder = async (revealUnread = false) => {
    const el = document.scrollingElement;
    if (!el || loadingOlder) return;
    setLoadingOlder(true);
    setUnreadError(false);
    restore.current = {
      revealUnread, height: el.scrollHeight, top: el.scrollTop, head: messages?.[0]?.id ?? null,
      pinned: sheetsOpen && listRef.current ? capturePlace(listRef.current) : null,
    };
    try {
      // One bounded request per tap. Keep regular history pages small.
      await loadOlderMessages(id, revealUnread && earlierUnread > 100 ? 200 : 100);
    } catch {
      if (revealUnread) setUnreadError(true);
      else toast("Could not load older messages", "error");
    } finally {
      // An anchor the prepend did not spend (nothing older came) must not
      // be spent by a later structural change.
      restore.current = null;
      setLoadingOlder(false);
    }
  };

  if (load === "missing" || error === "gone") {
    return (
      <div className="page">
        <TopBar title="Thread" backTo={backTo} />
        <div className="empty">
          <div className="glyph">
            <IconTrash />
          </div>
          <h2>This thread is gone</h2>
          <p>It was deleted, or the link is wrong.</p>
          <button type="button" className="btn" style={{ marginTop: 14 }} onClick={() => goBack("/")}>
            Back to the inbox
          </button>
        </div>
      </div>
    );
  }

  const title = thread?.title || thread?.agent || "Thread";
  const agent = thread?.title && thread.agent;
  const who = agent || thread?.external_id;
  const project = thread && sessionProject(thread);
  const projectLabel = project && (
    <span className="thread-project" title={project.path}>
      <IconFolder role="img" aria-label="Project" /><bdi>{project.name}</bdi>
    </span>
  );
  const archived = focusedMessage && !items.some(it => it.kind === "message" && it.m.id === focusedMessage.id);
  const canLoadRecent = hasOlder && !moreUnread && !finding;
  // Keep pending questions in reach. Otherwise the agent controls can
  // use the byline when the keyboard or landscape leaves little height.
  const compact = short && !!relay && !pending?.length && !finding && !adjusting;
  // A desktop split reserves room for the controls. On tablets the title
  // only has that room when the thread list is collapsed.
  const besideTitle = !short && (desktop || !!showList);
  const controls = controlRelay && <>
    <RelayBadge relay={controlRelay} onOpen={() => setRelayMenu(true)} />
    <NotifyBell relay={controlRelay} onSend={sendCommand} />
  </>;
  // On phones, share the fourth toolbar slot with Session explorer. If
  // both are useful, pin the gallery beside the scrollable overview.
  const mobileGallery = hasFiles && (attached || hasOlder);
  const hasLead = !!pending?.length || (!besideTitle && !!relay);
  const metadata = thread && overviewFields(thread, project?.path);
  // A lone field shouldn't take a second toolbar. Leave room for controls
  // and retain the separate row when it holds other actions or a summary.
  const crowded = smallPhone && (hasArtifacts || mobileGallery) && (thread?.starred || thread?.muted || session);
  const inByline = thread && metadata && metadata.other.length > 0 && !crowded &&
    !thread.description && !thread.summary && !hasLead && !compact &&
    (besideTitle || !(mobileGallery && hasArtifacts)) &&
    metadata.other.length + Number(!!project) <= (besideTitle ? 2 : 1);
  const filesLink = hasFiles && (
    <button type="button" className={`icon-btn thread-files-link${mobileGallery && !hasArtifacts ? " mobile" : ""}`}
      title="Files and images" aria-label="Files and images" aria-haspopup="dialog" onClick={() => setFilesOpen(true)}>
      <IconFolder aria-hidden />
    </button>
  );

  return (
    <div className="page thread-page">
      {settingsOpen && <ThreadSettingsPanel thread={id} onClose={() => navigate(`/t/${id}`)} />}
      <TopBar
        toolbar={adjusting && <ReadingControls onClose={() => {
          flushSync(() => setAdjusting(false));
          optionsButton.current?.focus({ preventScroll: true });
        }} />}
        title={
          thread ? (
            <button type="button" className="thread-heading" title="Thread details" aria-haspopup="dialog" onClick={() => setDetails(true)}>
              <span dir="auto" className="thread-heading-name">{title}</span>
              <IconChevron aria-hidden />
              {(who || project || inByline || session || thread.starred || thread.muted) && (
                <small className="thread-byline">
                  {who && <bdi className={agent ? undefined : "thread-external"}>{who}</bdi>}
                  {!compact && projectLabel}
                  {inByline && <BylineFields items={metadata.other} />}
                  {thread.starred && <ThreadStar />}
                  {thread.muted && <IconBellOff aria-label="Muted" />}
                  {session && <SessionMark relay={null} stopping={stopping} />}
                </small>
              )}
            </button>
          ) : title
        }
        backTo={backTo}
        subtitle={compact && <span className="short-controls">{controls}{projectLabel}</span>}
        navigation={showList}
        switcher={{ current: id, open: () => setSwitching("pointer") }}
        right={
          <>
            {besideTitle && controls && <div className="title-controls">{controls}</div>}
            {thread && <ThreadArtifacts key={id} thread={id} onAvailable={setHasArtifacts} />}
            {filesLink}
            <FindButton button={findButton} items={items} finding={finding} onJump={jumpToMessage}
              onIndex={canJump ? openIndex : undefined} onClick={() => finding ? closeFind() : setSearchThread(id)} />
            <button type="button" className="icon-btn" aria-label="Settings" title="Thread settings" onClick={() => navigate(`/t/${id}?panel=settings`)}><IconSettings aria-hidden="true" /></button>
            <button ref={optionsButton} type="button" className="icon-btn" aria-label="Thread options" onClick={() => setMenu(true)}><IconMore /></button>
          </>
        }
        status={loaded && !boundary ? <ThreadRefresh failed={load === "error"} retry={retry} /> : undefined}
        below={finding ? (
          <ThreadSearch thread={id} items={items} held={held} hasOlder={!!hasOlder} loading={loadingOlder} onEarlier={loadOlder} onMatch={setMatch} onClose={closeFind} />
        ) : thread && metadata && !compact && !inByline ? (
          <ThreadOverview thread={thread} metadata={metadata} onDetails={() => setDetails(true)} onRename={() => setRenaming(true)}
            mobileFiles={mobileGallery && hasArtifacts && filesLink}
            lead={hasLead ? (
              <>
                {!!pending?.length && <PendingQuestions questions={pending} />}
                {!besideTitle && controls}
              </>
            ) : null} />
        ) : null}
      />
      {markdown.reader}
      <div ref={listRef} className={transcriptAgent ? "messages transcript" : "messages"} onClick={markdown.onClick}
        onKeyDown={moveMessageAction} aria-keyshortcuts="Alt+ArrowUp"
        data-visited-thread={loaded ? id : undefined}
        data-reading-thread={!atBottom && !highlightMessage && !highlightQuestion ? "" : undefined}
        data-reading-end={items.length ? itemKey(items[items.length - 1]!) : undefined}>
        <MessageActionProvider open={setMessageMenu} reuse={reuseText}>
          {archived && (
            <LinkedMessage
              key={focusedMessage.id}
              selected={focusedMessage}
              recent={messages ?? []}
              loadRecent={canLoadRecent ? () => void loadOlder() : undefined}
              loadingRecent={loadingOlder}
              onClose={() => {
                navigate(`/t/${id}`, { replace: true, transition: false });
                requestAnimationFrame(() => scrollToBottom());
              }}
              render={(m, selected) => (
                <MessageBubble transcriptAgent={transcriptAgent} key={m.id} m={m} grouped={false} showMeta searchHit={selected}
                  inspectThread={hasArtifacts ? thread : undefined} onOpen={openViewer} onQuote={setOriginal} onReply={quoteReply} />
              )}
            />
          )}
          {questionNotice}
          {held.map((q) => <QuestionCard key={q.id} q={q} searchHit={finding && match === q.id} highlight={highlightQuestion === q.id} />)}
          {!archived && canLoadRecent && (
            <button type="button" className="btn small" style={{ alignSelf: "center" }} disabled={loadingOlder} onClick={() => void loadOlder()}>
              {loadingOlder ? "Loading…" : "Load earlier messages"}
            </button>
          )}
          {!loaded && (load === "error" && error
            ? <ThreadRecovery error={error} retry={retry} />
            : <ThreadLoading />)}
          {loaded && !questionNotice && !held.length && !focusedMessage && items.length === 0 && (
            <div className="empty">
              <h2>Nothing here yet</h2>
              <p>Messages from the agent will appear here, and you can reply below.</p>
            </div>
          )}
          {items.map((it, i) => {
            const prev = items[i - 1];
            const next = items[i + 1];
            const showDay = !prev || !sameDay(prev.at, it.at);
            const grouped = !showDay && i !== newIndex && groupedWith(prev, it);
            const author = grouped && !transcriptAgent && progressAuthor(it);
            const showMeta = i + 1 === newIndex || !groupedWith(it, next);
            return (
              <div key={itemKey(it)} style={{ display: "contents" }}
                data-continued={author && prev && author === progressAuthor(prev) ? "" : undefined}
                data-linked={it.kind === "message" && it.m.id === focusedMessage?.id ? "" : undefined}>
                {showDay && (canJump ? (
                  <button type="button" className="day-divider" data-thread-day={it.at} aria-haspopup="dialog"
                    aria-label={"Jump to day, " + dayLabel(it.at)} title="Jump to day" onClick={() => openIndex(it.at)}>
                    {dayLabel(it.at)}
                  </button>
                ) : <div className="day-divider" data-thread-day={it.at}>{dayLabel(it.at)}</div>)}
                {i === newIndex && boundary && (
                  <div ref={dividerRef} tabIndex={-1} className="unread-start">
                    <div className="new-divider">
                      {moreUnread && `Latest ${boundary.count - earlierUnread} of `}
                      {boundary.count} new {boundary.count === 1 ? "message" : "messages"}
                    </div>
                    {moreUnread && unreadError && <p role="status">Could not load older messages</p>}
                    {moreUnread && (
                      <button type="button" aria-disabled={loadingOlder} onClick={() => void loadOlder(true)}>
                        <IconDown aria-hidden />{loadingOlder ? "Loading…" : "Show earlier updates"}
                      </button>
                    )}
                  </div>
                )}
                {it.kind === "message" ? <MessageBubble transcriptAgent={transcriptAgent} m={it.m} searchHit={(finding && match === it.m.id) || focusedMessage?.id === it.m.id || jumpedTo === it.m.id} grouped={grouped} showMeta={showMeta} inspectThread={hasArtifacts ? thread : undefined} onOpen={openViewer} receipt={retried.has(it.m.id) ? "retried" : receipts[it.m.id]} relayName={relayName} hostName={host} onRetry={retryReceipt} onQuote={setOriginal} onReply={quoteReply} /> : <QuestionCard q={it.q} searchHit={finding && match === it.q.id} highlight={highlightQuestion === it.q.id} />}
              </div>
            );
          })}
        </MessageActionProvider>
        {activity && <ActivityBubble a={activity} blocked={relayBlocked(thread)}
          screenAction={session && !stopping && !thread?.archived_at && relay?.state === "blocked" && (
            <button type="button" className="request-screen" disabled={!!screenRequest} onClick={() => sendCommand("/screen")}
              title="Send /screen to post a terminal snapshot in this thread">
              <IconTerminal aria-hidden />
              {!screenRequest ? "Show screen" : screenRequest.sent ? "Requested" : "Requesting…"}
            </button>
          )} />}
        <div ref={bottomRef} />
      </div>
      {loaded && !finding && <PromptNavigation items={items} list={listRef} onJump={jumpToMessage} />}
      <SwipeBack list={listRef} />
      <SwipeReply key={`swipe-${id}`} list={listRef} onReply={quoteReply} />
      {original && <OriginalMessage thread={id} source={original} onJump={showInThread} onClose={() => setOriginal(null)} />}
      {messageMenu && <MessageActionSheet menu={messageMenu} backTo={backTo} onClose={closeMessageMenu} />}
      {index && <ThreadIndex list={listRef} items={items} earlier={hasOlder ? loadOlder : undefined}
        loading={loadingOlder} reading={index} onClose={messageId => { setJumpedTo(messageId); setIndex(null); }} />}
      <Composer
        navigation={!atBottom && !finding && loaded && items.length > 0 &&
          <ThreadJump list={listRef} arrivals={arrivals} onCatchUp={() => setUnseen(null)} onLatest={scrollToBottom} />}
        key={id}
        threadId={id}
        ended={sessionEnded(messages, questions, thread)}
        relay={relay}
        host={host}
        onSending={handleSending}
        onCommand={sendCommand}
        onQuote={setOriginal}
        handle={composer}
      />
      {relayMenu && controlRelay && <RelaySheet thread={id} relay={controlRelay} requestingScreen={!!screenRequest} onClose={() => setRelayMenu(false)} onSend={sendCommand} stopSession={stoppable ? { label: stoppable.stop?.label || "Stop session", onClick: () => { setRelayMenu(false); setStopOpen("stop"); } } : undefined} />}
      {stopOpen && stoppable && <StopSessionSheet session={stoppable} archive={stopOpen === "archive"} onClose={() => setStopOpen(false)} onArchived={() => { if (window.location.pathname === `/t/${id}`) goBack("/"); }} />}
      {viewing && <ImageViewer {...viewing} onReply={replyToImage} onClose={() => setViewing(null)} />}

      {filesOpen && <ThreadFiles thread={id} title={title} onClose={() => setFilesOpen(false)} onMessage={showInThread} />}

      {historyOpen && (
        <QuestionHistory questions={questions ?? []} onClose={() => setHistoryOpen(false)} onJump={q => {
          setHistoryOpen(false);
          if (finding) closeFind();
          // Make a card from an older page available without fetching every
          // intervening message. As its page loads it rejoins the timeline.
          setHistoryQuestion(q.id);
          focusQuestion(q);
        }} />
      )}
      {switching && <ThreadSwitcher current={id} keyboard={switching === "keyboard"} onClose={() => setSwitching(null)} />}
      {menu && thread && (
        <ThreadOptions
          thread={thread}
          onClose={() => setMenu(false)}
          onSwitch={() => setSwitching("pointer")}
          onReading={() => setAdjusting(true)}
          onRename={() => setRenaming(true)}
          onDelete={() => setConfirmDelete(true)}
          onFiles={hasFiles ? () => setFilesOpen(true) : undefined}
          onJump={canJump ? () => openIndex() : undefined}
          onQuestions={questions?.length ? () => setHistoryOpen(true) : undefined}
          relay={relay ? { label: relayAgent(relay), open: () => setRelayMenu(true) } : undefined}
          stop={stoppable ? { label: stoppable.stop?.label || "Stop session", confirm: setStopOpen } : undefined}
        />
      )}
      {confirmDelete && thread && (
        <ConfirmSheet
          title="Delete this thread?"
          body={`Everything in "${title}" is removed for good, including attachments. This cannot be undone.`}
          confirmLabel="Delete thread"
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => {
            deleteThread(id)
              .then(() => {
                toast("Thread deleted");
                goBack("/");
              })
              .catch((e) => toast(e.message, "error"));
          }}
        />
      )}
      {details && thread && (
        <ThreadDetails thread={thread} onClose={() => setDetails(false)} onRename={() => { setDetails(false); setRenaming(true); }} />
      )}
      {renaming && thread && <RenameSheet key={`rename-${id}`} thread={thread} onClose={() => setRenaming(false)} />}
    </div>
  );
}

/** A session that has said goodbye: the composer says so instead of pretending.
 * The agent's own `session_end` marker decides, and any later agent message
 * or question lifts it; a reply from the user does not. Threads from before
 * the marker existed fall back to reading the preview. */
function sessionEnded(messages: Message[] | undefined, questions: Question[] | undefined, t: Thread | undefined): boolean {
  let marker: Message | null = null;
  for (const m of messages ?? []) {
    if (m.sender === "system" && (m.meta.kind === "session_end" || m.meta.kind === "session_start")) marker = m;
  }
  if (marker) {
    if (marker.meta.kind !== "session_end") return false;
    const since = marker.created_at;
    if ((messages ?? []).some((m) => m.sender !== "user" && compareTimestamps(m.created_at, since) > 0)) return false;
    if ((questions ?? []).some((q) => compareTimestamps(q.created_at, since) > 0)) return false;
    return true;
  }
  return !!t && t.preview_sender === "system" && /session (ended|finished|stopped|was interrupted)|finished this session/i.test(t.preview);
}

type BubbleProps = {
  m: Message;
  grouped: boolean;
  showMeta: boolean;
  inspectThread?: Thread;
  onOpen: (images: Attachment[], index: number) => void;
  /** In a relay thread: what the host agent knows about this message of the user's. */
  receipt?: RelayReceipt | "retried";
  /** The relayed agent's name ("Codex"), for receipts. */
  transcriptAgent?: string;
  relayName?: string;
  /** The host agent's name (the thread's agent), for receipts. */
  hostName?: string;
  onRetry?: (m: Message) => Promise<void>;
  onQuote: (quote: LinkedQuote) => void;
  onReply?: (quote: string, messageId: string) => void;
  searchHit?: boolean;
};

const MessageBubble = memo(function MessageBubble(props: BubbleProps) {
  switch (relayKind(props.m)) {
    case "send":
      return <RelaySendBubble {...props} />;
    case "report":
      return <RelayReportBubble {...props} />;
    case "screen":
      return <RelayScreenBubble {...props} />;
  }
  return <TranscriptBubble {...props} />;
});

/** Which of the relay message kinds this is, if any. */
function relayKind(m: Message): "send" | "report" | "screen" | "" {
  if (m.sender !== "agent") return "";
  if (isRelaySend(m)) return "send";
  if (m.meta.kind === "relay_report") return "report";
  if (m.meta.kind === "relay_screen" && (m.attachments ?? []).length === 0) return "screen";
  return "";
}

/** What the host agent itself typed to a relayed agent. */
function isRelaySend(m: Message): boolean {
  return m.sender === "agent" && m.meta.kind === "relay_send" && (m.attachments ?? []).length === 0;
}

/** Splits the host's "→ Codex:\n…" into who it went to and what was sent. */
function relaySendParts(m: Message): { to: string; text: string } {
  const head = /^→ ([^\n]+?):\n/.exec(m.body);
  if (head) return { to: head[1] as string, text: m.body.slice(head[0].length) };
  const via = typeof m.meta.via === "string" ? m.meta.via.split("→").pop()?.trim() : "";
  const relay = typeof m.meta.relay === "string" ? m.meta.relay : "";
  return { to: via || relay || "the agent", text: m.body };
}

/** A relay send folds to one line, since it repeats what the user asked for
 * in the agent's own terms; a tap shows exactly what was sent. */
function RelaySendBubble({ m, grouped, showMeta, inspectThread, searchHit }: BubbleProps) {
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => { if (searchHit) setOpen(true); }, [searchHit]);
  const { to, text } = relaySendParts(m);
  const html = useMemo(() => (open ? renderText(text) : ""), [open, text]);
  const via = typeof m.meta.via === "string" ? m.meta.via : "";
  const firstLine = text.split("\n").find((l) => l.trim()) ?? "";
  return (
    <div id={`message-${m.id}`} className={`msg agent relay-send ${grouped ? "grouped" : ""}`}>
      <div className={`relay-bubble ${open ? "open" : ""}`}>
        <button type="button" className="relay-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <IconSend aria-hidden="true" />
          <span className="relay-to">Sent to {to}</span>
          {!open && <span className="relay-line">{firstLine}</span>}
          <IconChevron className="relay-chevron" aria-hidden="true" />
        </button>
        {open && <div dir="auto" className="relay-text" dangerouslySetInnerHTML={{ __html: html }} />}
      </div>
      <MessageFooter m={m} showMeta={showMeta} inspectThread={inspectThread} detail={via && <span>via {via}</span>}
        copy={{ text, label: "Copy message" }} />
    </div>
  );
}

const metaText = (v: unknown) => (typeof v === "string" ? v : "");

/** "4m · 23 tool calls · interrupted". */
function reportStats(meta: Record<string, unknown>): string {
  if (reportMidTurn(meta)) return "while working";
  const parts: string[] = [];
  const duration = reportDuration(meta);
  if (duration) parts.push(duration);
  if (typeof meta.tools === "number" && meta.tools > 0) parts.push(`${meta.tools} tool call${meta.tools === 1 ? "" : "s"}`);
  if (meta.interrupted === true) parts.unshift("interrupted");
  return parts.join(" · ");
}

/** Keep short reports readable and selectable. Only longer or structured
 * reports need a separate preview and expansion control. */
function RelayReportBubble({ m, transcriptAgent, grouped, showMeta, inspectThread, onReply, onOpen, searchHit }: BubbleProps) {
  const ref = useRef<HTMLDivElement>(null);
  const part = reportPart(m.meta);
  const text = reportText(m.body, part);
  const whole = !part;
  const brief = useMemo(() => whole && isBriefReport(text), [text, whole]);
  const gallery = m.attachments && m.attachments.length > 1 && m.attachments.every(a => a.kind === "image");
  const [expanded, setOpen] = useState(false);
  const open = expanded && !brief;
  useLayoutEffect(() => { if (searchHit && !brief) setOpen(true); }, [searchHit, brief]);
  const html = useMemo(() => (open || brief ? renderMarkdown(text) : ""), [open, brief, text]);
  const who = agentName(metaText(m.meta.agent) || metaText(m.meta.relay));
  const stats = reportStats(m.meta);
  const { lead, preview } = useMemo(() => brief ? { lead: text, preview: "" } : reportPreview(text), [brief, text]);
  const toggle = useRef<HTMLButtonElement>(null);
  const change = (expanded: boolean) => {
    // Only manual changes move the viewport. Search owns its own position.
    flushSync(() => setOpen(expanded));
    if (!expanded) toggle.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
  };
  const important = m.importance === "important";
  const header = (
    <span className="report-head">
      {important && <span className="important-chip"><IconBolt aria-hidden /><span>Important</span></span>}
      <span className="report-title">{who}<span>&rsquo;s report</span></span>
      {part && <span className="report-part">part {part.part} of {part.parts}</span>}
      {stats && <span title={stats} className={`report-stats${m.meta.interrupted === true ? " interrupted" : ""}`}>{stats}</span>}
      {!brief && <IconChevron className="relay-chevron" aria-hidden="true" />}
    </span>
  );
  return (
    <div ref={ref} id={`message-${m.id}`} className={`msg agent relay-report ${important ? "important" : ""} ${grouped ? "grouped" : ""}`}>
      <div className={`report-card ${open ? "open" : ""}`}>
        {brief ? (
          <div className="report-content">
            {header}
            <div className="report-line md body" dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        ) : (
          <button ref={toggle} type="button" className="report-content report-toggle" aria-expanded={open}
            data-quote={open ? undefined : quoteLine(lead)} onClick={() => change(!open)}>
            {header}
            {!open && preview && <span dir="auto" className="report-line">{preview}</span>}
          </button>
        )}
        <MessageFooter m={m} author={transcriptAgent && who} showMeta={showMeta} inspectThread={inspectThread}
          copy={{ text, label: part ? `Copy part ${part.part} of ${part.parts}` : "Copy report" }}
          reply={onReply && lead ? { onReply, fallback: lead, label: `Reply to ${who}'s report` } : undefined} />
        {open && <div className="md body report-body" dangerouslySetInnerHTML={{ __html: html }} />}
        {!!m.attachments?.length && (
          <div className="report-files"><AttachmentList items={m.attachments} onOpen={onOpen} /></div>
        )}
        {gallery && !open && <CompareButton className="report-compare" items={m.attachments} />}
        {open && (
          <button type="button" className="show-less" onClick={() => change(false)}>
            Show less
          </button>
        )}
      </div>
    </div>
  );
}

/** The text of a screen snapshot: the fenced block the host posts, without its fences. */
function screenText(body: string): string {
  const fenced = /^\s*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n?\1\s*$/.exec(body);
  const text = fenced ? (fenced[2] as string) : body;
  return text.replace(/[ \t]+$/gm, "").replace(/\s+$/, "");
}

/** Keep the terminal columns intact in chat. Long snapshots show the
 * latest lines, unless search needs the whole text to locate a passage. */
function RelayScreenBubble({ m, grouped, showMeta, inspectThread, searchHit }: BubbleProps) {
  const text = useMemo(() => screenText(m.body), [m.body]);
  const count = useMemo(() => countLines(text), [text]);
  const [showAll, setShowAll] = useState(false);
  const [reading, setReading] = useState(false);
  useLayoutEffect(() => { if (searchHit) setShowAll(true); }, [searchHit]);
  const folded = !showAll && count > 16;
  const preview = useMemo(() => {
    if (!folded) return text;
    // Scan only the tail instead of allocating an array of every line.
    let start = text.length;
    for (let line = 0; line < 12; line++) start = text.lastIndexOf("\n", start - 1);
    return text.slice(start + 1);
  }, [text, folded]);
  const who = agentName(metaText(m.meta.agent) || metaText(m.meta.relay));
  const label = `${who}'s screen`;
  return (
    <div id={`message-${m.id}`} className={`msg agent relay-screen ${grouped ? "grouped" : ""}`}>
      <div className="screen-card">
        <div className="screen-head">
          <IconTerminal aria-hidden="true" />
          <span className="screen-label">Screen</span>
          <span className="screen-who">{who}</span>
          <button type="button" className="message-action screen-expand" title="Expand terminal snapshot"
            aria-label="Expand terminal snapshot" aria-haspopup="dialog"
            onClick={event => {
              event.currentTarget.focus({ preventScroll: true });
              setReading(true);
            }}>
            {folded ? `All ${count.toLocaleString()} lines` : "Expand"}
            <IconMaximize aria-hidden />
          </button>
          <CopyButton text={text} className="message-action" label="Copy screen" />
        </div>
        <pre className="screen-text" tabIndex={0} aria-label={folded ? `${label}, last 12 lines` : label}>{preview}</pre>
      </div>
      {reading && createPortal(<CodeReader terminal snippet={{ text, language: label }} onClose={() => setReading(false)} />, document.body)}
      <MessageFooter m={m} showMeta={showMeta} inspectThread={inspectThread} />
    </div>
  );
}

/** Under the user's own message in a relay thread: where it got to. */
function Receipt({ m, status, agent, host, onRetry }: {
  m: Message; status: Exclude<RelayReceipt, "delivered"> | "retried"; agent: string; host: string; onRetry?: BubbleProps["onRetry"];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const who = agent || "The agent";
  // The receipt state "eagent" is protocol: the host kept the message.
  const text = { sent: `→ ${who}`, held: "Held for the end of its turn", eagent: `Kept for ${host || "the host"}`, failed: "Not delivered", retried: "Sent again" }[status];
  const canRetry = status === "failed" && onRetry && m.origin === "session";
  const files = m.attachments?.length ?? 0;
  const retry = async () => {
    if (busy || !onRetry) return;
    setBusy(true);
    setError("");
    try {
      await onRetry(m);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className={`receipt ${status}`}>
      {!(canRetry && busy) && (status === "failed" && error ? <span role="alert">{error}</span> : text)}
      {canRetry && (
        <button type="button" className="receipt-retry" disabled={busy} aria-busy={busy}
          title={`Retry delivery to ${who}`} onClick={() => void retry()}>
          {busy ? <span className="spinner" aria-hidden /> : <IconRefresh aria-hidden />}
          {busy ? `Resending to ${who}…` : files ? `Retry with ${files} ${files === 1 ? "file" : "files"}` : "Retry"}
        </button>
      )}
    </span>
  );
}

function TranscriptBubble({ m, transcriptAgent, grouped, showMeta, inspectThread, onOpen, receipt, relayName, hostName, onRetry, onReply, onQuote, searchHit }: BubbleProps) {
  const kind = typeof m.meta.kind === "string" ? m.meta.kind : "";
  const via = typeof m.meta.via === "string" ? m.meta.via : "";
  const attachments = m.attachments ?? [];
  const hasMedia = attachments.some((a) => a.kind === "image");
  const hasBody = m.body.trim().length > 0;
  const mirrored = m.sender === "user" && m.origin === "token";
  const author = transcriptAgent && m.sender !== "system"
    ? m.sender === "user" ? replySource(m.origin) : transcriptAgent
    : undefined;
  // A confirmed delivery fits beside the time. Keep all other states,
  // including the Retry action, on a full-width line.
  const delivery = m.sender === "user" && receipt === "delivered" ? `${relayName || "The agent"} has it` : undefined;
  const important = m.importance === "important";
  const inline = !author && m.sender !== "system" && (!important || m.sender === "agent") &&
    (!receipt || delivery) && (!via || mirrored) && !attachments.length && kind !== "notification" && m.body.length <= 240;
  return (
    <div id={`message-${m.id}`} className={`msg ${m.sender} ${author ? "transcript-line" : inline ? "inline-tools" : ""} ${important ? "important" : ""} ${grouped ? "grouped" : ""} ${mirrored ? "mirrored" : ""}`}>
      {important && !author && !inline && <span className="important-chip">Important</span>}
      <div className={`bubble ${m.sender === "system" ? "" : "md"} ${hasMedia ? "has-media" : ""}`}>
        {important && inline && <span className="important-flag" role="img" aria-label="Important" title="Important"><IconBolt aria-hidden /></span>}
        {hasBody && <MessageBody message={m} searchHit={searchHit} onQuote={onQuote} />}
        {attachments.length > 0 && <AttachmentList items={attachments} onOpen={onOpen} />}
      </div>
      <MessageFooter m={m} author={author} quickActions showMeta={showMeta} inspectThread={inspectThread}
        copy={hasBody ? { text: m.body, label: "Copy message" } : undefined}
        delivery={delivery}
        receipt={m.sender === "user" && receipt && receipt !== "delivered" && <Receipt m={m} status={receipt} agent={relayName ?? ""} host={hostName ?? ""} onRetry={onRetry} />}
        detail={<>
          {kind === "notification" && <span>needs attention</span>}
          {!mirrored && via && <span>via {via}</span>}
        </>}
        reply={onReply && m.sender === "agent" && (hasBody || attachments.length > 0)
          ? { onReply, fallback: hasBody ? m.body : attachments.map(a => a.filename).join(", "), label: "Reply to message" }
          : undefined} />
    </div>
  );
}

/** The agent's live status: "running tests…" with a timer once it has taken a while. */
function ActivityBubble({ a, blocked, screenAction }: { a: Activity; blocked?: boolean; screenAction?: ReactNode }) {
  const elapsed = useElapsed(a.since);
  if (a.kind === "waiting") {
    // A relayed agent stopped on its screen waits on the user to look: it
    // reads like a question waiting, not like an agent at rest.
    return (
      <div className={`activity-waiting${blocked ? " blocked" : ""}`}>
        <span role="status">{a.text === "Waiting for your next message" ? "Ready for your message" : a.text}</span>
        {screenAction}
      </div>
    );
  }
  // Only the text is live: the timer ticks every second and would otherwise
  // be re-announced by a screen reader for as long as the agent works.
  return (
    <div className="msg agent activity-msg">
      <div className={`bubble activity ${a.kind}`}>
        <span className="act-dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        <span className="act-text" role="status" aria-live="polite">
          {a.text}
        </span>
        {elapsed >= 15 && (
          <span className="act-time" title="How long the agent has been busy" aria-hidden="true">
            {formatElapsed(elapsed)}
          </span>
        )}
      </div>
    </div>
  );
}

// Keep the composer still for ordinary fast responses. The button spinner
// is immediate, with a longer explanation only when a send takes time.
function SendingStatus({ recipient }: { recipient: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 450);
    return () => window.clearTimeout(timer);
  }, []);
  return slow ? <div className="reply-delivery" role="status">Sending{recipient ? ` to ${recipient}` : ""}…</div> : null;
}

type ComposerProps = {
  navigation?: ReactNode;
  threadId: string;
  ended: boolean;
  relay: ThreadRelay | null;
  host: string;
  onSending: (sending: boolean) => void;
  onCommand: (command: string) => void;
  onQuote: (source: LinkedQuote) => void;
  handle: React.MutableRefObject<ComposerHandle | null>;
};

function Composer({ navigation, threadId, ended, relay, host, onSending, onCommand, onQuote, handle }: ComposerProps) {
  const attachmentsEnabled = useStore((s) => s.attachmentsEnabled);
  const connection = useStore((s) => s.connection);
  const draft = useStore(s => s.drafts[threadId] ?? emptyReply);
  const { text, quote, route, attempt, replyTo } = draft;
  const busy = !!attempt && !attempt.error;
  const prefix = quotePrefix(quote);
  const replyText = text.slice(prefix.length);
  const uploads = useDraftUploads(threadId);
  const [dragging, setDragging] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const draftTimer = useRef<number | undefined>(undefined);
  const { enterSends, sendKey } = useReplyKeys();
  // In a relay thread: who the next message is for (null leaves it to the
  // host agent, which passes it on unless it is meant for the host; route
  // "eagent" is the protocol's word for the host), and a long press on send
  // for when the agent gets it.
  const live = !!relay && relay.state !== "stopped";
  const agent = relay ? relayAgent(relay) : "";
  // While the agent is in a turn, a stop button sits in the field: it
  // interrupts the step it is on and leaves the field free for a message.
  const working = relay?.state === "working";
  const [stopping, setStopping] = useState(false);
  useEffect(() => setStopping(false), [relay?.state, threadId]);
  const toAgent = live && route !== "eagent";
  const [editor, setEditor] = useState<SelectionRange | null>(null);
  const [sendMenu, setSendMenu] = useState(false);
  // Keep the recipient visible even after the placeholder disappears.
  const [routeOpen, setRouteOpen] = useState(false);
  const routeRef = useRef<HTMLDivElement>(null);
  const pressOrigin = useRef({ x: 0, y: 0 });
  const pressTimer = useRef<number | undefined>(undefined);
  const suppressClick = useRef(false);
  useEffect(() => {
    setRouteOpen(false);
  }, [agent, relay?.target, live]);
  useEffect(() => {
    setSendMenu(false);
    window.clearTimeout(pressTimer.current);
  }, [agent, relay?.target, toAgent]);
  useEffect(() => {
    if (!routeOpen) return;
    const picker = routeRef.current;
    picker?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    const away = (e: Event) => {
      if (!picker?.contains(e.target as Node)) setRouteOpen(false);
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("focusin", away, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("focusin", away, true);
    };
  }, [routeOpen]);
  const routeKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && routeOpen) {
      e.preventDefault();
      setRouteOpen(false);
      routeRef.current?.querySelector<HTMLButtonElement>(".route-pip")?.focus({ preventScroll: true });
    } else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      if (!routeOpen) {
        setRouteOpen(true);
        return;
      }
      const items = Array.from(routeRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
      const from = items.indexOf(document.activeElement as HTMLButtonElement);
      const delta = e.key === "ArrowDown" ? 1 : -1;
      const next = (from + delta + items.length) % items.length;
      items[e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : next]?.focus();
    }
  };
  const pickRoute = (r: EagentRoute) => {
    editReply(threadId, { route: r });
    setRouteOpen(false);
    ref.current?.focus();
  };
  // The click a long press's lift produces is swallowed once; any later
  // press resets that.
  useEffect(() => {
    const reset = () => {
      suppressClick.current = false;
    };
    window.addEventListener("pointerdown", reset, true);
    return () => {
      window.removeEventListener("pointerdown", reset, true);
      window.clearTimeout(pressTimer.current);
    };
  }, []);

  // Toasts and focused question controls clear the whole composer.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    let height = el.offsetHeight;
    const apply = () => {
      const next = el.offsetHeight;
      const growth = next - height;
      height = next;
      document.documentElement.style.setProperty("--composer-h", `${height}px`);
      // A multi-line draft or new attachments can cover the last reply.
      // Only follow the growth if the reader was at the bottom before it.
      const page = document.scrollingElement;
      if (!page || growth <= 0 || sheetsOpen) return;
      const gap = page.scrollHeight - page.clientHeight - page.scrollTop;
      if (gap > 0 && gap <= growth + 2) page.scrollTop = page.scrollHeight;
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty("--composer-h");
    };
  }, []);

  // Debounce disk writes while typing, but flush immediately on navigation
  // or backgrounding. A delayed write must never resurrect a sent draft.
  const flushDraft = useCallback(() => {
    if (draftTimer.current === undefined) return;
    window.clearTimeout(draftTimer.current);
    draftTimer.current = undefined;
    saveReplyText(threadId);
  }, [threadId]);
  useEffect(() => {
    window.addEventListener("pagehide", flushDraft);
    document.addEventListener("visibilitychange", flushDraft);
    return () => {
      window.removeEventListener("pagehide", flushDraft);
      document.removeEventListener("visibilitychange", flushDraft);
      flushDraft();
    };
  }, [flushDraft]);

  useGrowingTextarea(ref, replyText);

  const update = (value: string, nextQuote = quote, replyTo = draft.replyTo) => {
    editReply(threadId, { text: value, quote: nextQuote, replyTo });
    window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(flushDraft, 300);
  };

  // Keep focus and caret placement in the same gesture. A later animation
  // frame could overwrite a selection the reader has already started.
  const focusReply = (start?: number, end?: number) => {
    const el = ref.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(start ?? el.value.length, end ?? el.value.length);
  };
  // Undo belongs only to this exact draft. Typing, sending, or
  // switching threads retires it immediately.
  const [insertion, setInsertion] = useState<{ before: string; after: typeof draft } | null>(null);
  const canUndo = insertion?.after === draft;
  useEffect(() => {
    if (insertion && !canUndo) setInsertion(null);
  }, [insertion, canUndo]);
  const undoReuse = () => {
    if (!insertion || getState().drafts[threadId] !== insertion.after) return;
    flushSync(() => update(insertion.before));
    focusReply();
  };
  const undo = canUndo && (
    <button type="button" className="undo-reuse" aria-label="Undo" title="Undo adding text (Ctrl/⌘ Z)"
      aria-keyshortcuts="Control+Z Meta+Z" onMouseDown={e => e.preventDefault()} onClick={undoReuse}>
      <IconUndo aria-hidden /><span>Undo</span>
    </button>
  );
  useLayoutEffect(() => {
    handle.current = {
      reuse: (passage) => {
        if (busy) {
          toast("Wait for the current message to finish sending.");
          return;
        }
        const gap = !replyText || replyText.endsWith("\n\n") ? "" : replyText.endsWith("\n") ? "\n" : "\n\n";
        flushSync(() => {
          update(text + gap + passage);
          const after = getState().drafts[threadId];
          if (after) setInsertion({ before: text, after });
        });
        focusReply();
      },
      quote: (line, messageId) => {
        update(quotePrefix(line) + replyText, line, messageId);
        focusReply();
      },
    };
    return () => {
      handle.current = null;
    };
  });

  const addFiles = (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.size > 0);
    if (list.length === 0) return;
    if (!attachmentsEnabled) {
      toast("Attachments are not enabled on this server.", "error");
      return;
    }
    const room = 8 - uploads.length;
    if (list.length > room) toast(`You can attach up to 8 files per message.`, "error");
    for (const file of list.slice(0, Math.max(0, room))) {
      if (file.size > 25 * 1024 * 1024) {
        toast(`${file.name} is larger than 25 MB.`, "error");
        continue;
      }
      addUpload(threadId, file);
    }
  };

  const uploading = uploads.some((u) => !u.attachment && !u.error);
  const ready = uploads.filter((u) => u.attachment);
  const offline = connection === "offline";
  const canSend = !busy && ready.length === uploads.length && (replyText.trim().length > 0 || ready.length > 0);
  // The empty field already names the recipient. Keep the same picker and
  // textarea mounted when the first keystroke reveals delivery controls.
  const routed = live && !ended && !offline;
  const compact = routed && !quote && !uploads.length && !text && !attempt;
  const singleFile = uploads.length === 1 && !uploads[0]?.error && !navigation && !undo;
  const recipient = toAgent ? agent : host;
  const placeholder = offline ? "Offline. Your reply is kept until you're back."
    : !live ? "Write a reply…"
    : compact && navigation ? `To ${recipient}` : `Message ${recipient}…`;

  const agentTarget = relay?.target || agent;
  const target = toAgent ? agentTarget : host;
  const canRestoreRecipient = live && attempt?.routing &&
    attempt.target === (attempt.routing.route === "eagent" ? host : agentTarget);
  const routingFor = (delivery?: EagentDelivery | null): MessageRouting | undefined =>
    live && (!delivery || toAgent) ? { route: delivery ? "agent" : route, delivery: delivery ?? null } : undefined;
  const retry = attempt?.error ? retryState(attempt, target, routingFor(attempt.routing?.delivery), text, uploads, draft.replyTo) : null;

  const deliver = async (request: ReplyAttempt) => {
    // Reject a stale action or double tap before issuing another request.
    if (busy || (getState().drafts[threadId] ?? emptyReply) !== draft) return;
    flushDraft();
    editReply(threadId, { attempt: request });
    onSending(true);
    try {
      await sendMessage(threadId, request.body, request.files.map(f => f.id), request.key, request.routing, request.replyTo);
      confirmReply(threadId, request, draft);
      removeUploads(threadId, new Set(request.files.map(f => f.key)));
    } catch (e) {
      if (getState().drafts[threadId]?.attempt !== request) return;
      if (e instanceof AlreadyPostedError) {
        editReply(threadId, { attempt: undefined });
        toast(e.message, "error");
      } else {
        onSending(false);
        const error = e instanceof Error && e.message ? e.message : "Could not send";
        editReply(threadId, { attempt: { ...request, error } });
      }
    } finally {
      if (document.activeElement === document.body) ref.current?.focus();
    }
  };

  const send = (delivery?: EagentDelivery) => {
    if (!canSend || (delivery && !toAgent)) return;
    const routing = routingFor(delivery);
    const same = attempt && retryState(attempt, target, routing, text, uploads, draft.replyTo) === "same";
    return deliver({
      key: same ? attempt.key : newKey(),
      body: text.trim(), replyTo: draft.replyTo, target, recipient: toAgent ? agent : host, routing,
      files: ready.map(u => ({ key: u.key, id: u.attachment!.id, name: u.file.name })),
      summary: replySummary(replyText, ready),
    });
  };

  const openEditor = () => {
    const field = ref.current;
    if (!field) return;
    setEditor({ start: field.selectionStart + prefix.length, end: field.selectionEnd + prefix.length });
  };
  const expand = (
    <button type="button" className="expand-reply" aria-label="Expand reply" aria-haspopup="dialog" title="Expand reply (Ctrl/⌘ Shift Enter)" onClick={openEditor}>
      <IconMaximize aria-hidden /><span>Expand</span>
    </button>
  );

  const startPress = (event: React.PointerEvent) => {
    pressOrigin.current = { x: event.clientX, y: event.clientY };
    window.clearTimeout(pressTimer.current);
    if (!toAgent || !canSend) return;
    pressTimer.current = window.setTimeout(() => {
      suppressClick.current = true;
      if (navigator.vibrate) navigator.vibrate(8);
      setSendMenu(true);
    }, 450);
  };
  const endPress = () => window.clearTimeout(pressTimer.current);

  return (
    <>
    <div
      ref={wrapRef}
      className={`composer-wrap${compact ? " compact" : ""}${dragging ? " dragging" : ""}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        addFiles(e.dataTransfer.files);
      }}
    >
      {busy && <SendingStatus recipient={attempt.recipient} />}
      {attempt && retry && !attempt.dismissed && (
        <ReplyFailure attempt={attempt} state={retry}
          onDismiss={() => editReply(threadId, { attempt: { ...attempt, dismissed: true } })}
          onRestore={canRestoreRecipient ? () => editReply(threadId, { route: attempt.routing?.route ?? null }) : undefined}
          onRetry={() => {
            if (retry === "same" || retry === "edited") void deliver({ ...attempt, error: undefined });
          }} />
      )}
      {ended && <div className="composer-note">This session has ended. Your reply is kept here for the next one.</div>}
      <form
        className={routed ? "composer routed" : "composer"}
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <div className="composer-tools" data-single-file={singleFile || undefined}>
          {(quote || uploads.length > 0) && (
            <ReplyExtras threadId={threadId} quote={quote} replyTo={replyTo} uploads={uploads}
              onOpen={replyTo ? () => onQuote({ quote, replyTo }) : undefined}
              onEdit={() => {
                // Editing moves the quoted text into the field before selecting it.
                flushSync(() => update(text, ""));
                focusReply(2, 2 + quote.length);
              }}
              onRemove={() => { update(replyText, ""); focusReply(); }} />
          )}
          {live && (
            <div className="composer-routing">
              <div className="route-picker" ref={routeRef} onKeyDown={routeKey}>
                <button
                  type="button" className="route-pip" aria-label={`To ${recipient}. Change who gets it`}
                  aria-haspopup="menu" aria-expanded={routeOpen} onClick={() => setRouteOpen(open => !open)}
                >
                  <Avatar name={recipient} small />
                  <span>To <strong>{recipient}</strong></span>
                  <IconChevron aria-hidden="true" />
                </button>
                {routeOpen && (
                  <div className="route-pop" role="menu" aria-label="Who gets your message">
                    <button type="button" role="menuitemradio" aria-checked={toAgent} className={toAgent ? "active" : ""} onClick={() => pickRoute("agent")}>
                      <Avatar name={agent} small />
                      <span className="item-text">
                        <span>{agent}</span>
                        <small>Send directly to the coding agent.</small>
                      </span>
                    </button>
                    <button type="button" role="menuitemradio" aria-checked={!toAgent} className={!toAgent ? "active" : ""} onClick={() => pickRoute("eagent")}>
                      <Avatar name={host} small />
                      <span className="item-text">
                        <span>{host}</span>
                        <small>Ask {host} about status or settings.</small>
                      </span>
                    </button>
                  </div>
                )}
              </div>
              {navigation}
              {undo}
              {!compact && expand}
              {toAgent && !compact && (
                <button type="button" className="delivery-options" aria-label="Send options" title="Send options" disabled={!canSend} aria-haspopup="dialog" onClick={() => setSendMenu(true)}>
                  <IconClock aria-hidden="true" /><span><span>Send </span>options</span>
                </button>
              )}
            </div>
          )}
        </div>
        {attachmentsEnabled && (
          <>
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              accept="image/*,.pdf,.txt,.log,.md,.json,.csv,.zip"
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <button type="button" className="attach-btn" aria-label="Attach a file" onClick={() => fileRef.current?.click()}>
              <IconAttach />
            </button>
          </>
        )}
        {!live && navigation}
        <div className={`composer-field${working ? " with-stop" : ""}`}>
          <textarea
            dir="auto"
            ref={ref}
            rows={1}
            placeholder={placeholder}
            value={replyText}
            aria-label="Message"
            aria-describedby={quote ? "quoted-text" : undefined}
            enterKeyHint={enterSends ? "send" : "enter"}
            aria-keyshortcuts={`Control+Enter Meta+Enter${enterSends ? " Enter" : ""}`}
            onChange={(e) => update(prefix + e.target.value)}
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files ?? []);
              if (files.length > 0) {
                e.preventDefault();
                addFiles(files);
              }
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
              if (canUndo && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "z") {
                e.preventDefault();
                undoReuse();
              } else if (e.key === "Enter" && e.shiftKey && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                openEditor();
              } else if (e.key === "Enter" && !e.shiftKey && (e.metaKey || e.ctrlKey || enterSends)) {
                e.preventDefault();
                void send();
              }
            }}
          />
          {!live && expand}
          {!live && undo}
          {working && (
            <button
              type="button"
              className="stop-btn"
              aria-label={`Stop what ${agent} is doing`}
              title={`Stop what ${agent} is doing`}
              disabled={stopping}
              onClick={() => {
                setStopping(true);
                onCommand("/interrupt");
              }}
            >
              <IconStop aria-hidden="true" />
            </button>
          )}
        </div>
        {compact && expand}
        <button
          type="submit"
          className="send-btn"
          title={`Send (${sendKey})`}
          aria-label={live ? `Send to ${recipient}` : "Send"}
          aria-description={toAgent ? "Hold or right-click to interrupt it or wait for its turn" : undefined}
          disabled={!canSend}
          aria-busy={busy || uploading}
          onKeyDown={() => { suppressClick.current = false; }}
          onPointerDown={startPress}
          onPointerMove={e => {
            const { x, y } = pressOrigin.current;
            if (Math.hypot(e.clientX - x, e.clientY - y) >= 10) endPress();
          }}
          onPointerUp={endPress}
          onPointerLeave={endPress}
          onPointerCancel={endPress}
          onContextMenu={(e) => {
            if (!toAgent) return;
            e.preventDefault();
            if (canSend) setSendMenu(true);
          }}
          onClickCapture={(e) => {
            if (suppressClick.current) {
              e.preventDefault();
              e.stopPropagation();
              suppressClick.current = false;
            }
          }}
        >
          {busy || uploading ? <span className="spinner" /> : <IconSend />}
        </button>
      </form>
    </div>
    {editor && (
      <ReplyEditor recipient={toAgent ? agent : host} text={text} selection={editor} files={uploads.map(u => u.file.name)}
        onChange={value => update(value, value.startsWith(prefix) ? quote : "")}
        onClose={selection => {
          setEditor(null);
          requestAnimationFrame(() => focusReply(Math.max(0, selection.start - prefix.length), Math.max(0, selection.end - prefix.length)));
        }} />
    )}
    {sendMenu && toAgent && (
      <Sheet onClose={() => setSendMenu(false)} label={`Send to ${agent}`} className="delivery-sheet">
        <div className="sheet-title">
          <Avatar name={agent} small />
          <span>Send to {agent}</span>
          <button type="button" className="icon-btn" aria-label="Close send options" onClick={() => setSendMenu(false)}><IconClose /></button>
        </div>
        <div className="delivery-preview">
          {text.trim() && <p>{text.trim()}</p>}
          {ready.length > 0 && <small><IconAttach aria-hidden="true" />{ready.map(item => item.file.name).join(", ")}</small>}
        </div>
        <button type="button" className="item" disabled={!canSend} onClick={() => { setSendMenu(false); void send("after_turn"); }}>
          <IconClock aria-hidden="true" />
          <span className="item-text">
            <span>Send after this turn</span>
            <small>Let {agent} finish the current turn first.</small>
          </span>
        </button>
        <button type="button" className="item interrupt" disabled={!canSend} onClick={() => { setSendMenu(false); void send("interrupt"); }}>
          <IconBolt aria-hidden="true" />
          <span className="item-text">
            <span>Interrupt and send now</span>
            <small>Stop the current step and deliver this message.</small>
          </span>
        </button>
      </Sheet>
    )}
    </>
  );
}

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
