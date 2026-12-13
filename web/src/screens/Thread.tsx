import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AttachmentList, ImageViewer, UploadTray, type PendingUpload } from "../components/Attachments";
import { Avatar, ConfirmSheet, CopyButton, copyCode, Linkified, Sheet, sheetsOpen } from "../components/Common";
import { IconAlert, IconArchive, IconAttach, IconBell, IconBellOff, IconBolt, IconBranch, IconChevron, IconClock, IconClose, IconCoins, IconCopy, IconCpu, IconDown, IconEdit, IconFolder, IconMore, IconReply, IconSearch, IconSend, IconServer, IconSettings, IconStop, IconTerminal, IconTrash } from "../components/Icons";
import { NotifyBell, RelayBadge, RelaySheet, agentName, relayAgent, relayHost, relayReceipts, threadRelay } from "../components/Relay";
import { api } from "../lib/api";
import { formatElapsed, useElapsed, useLiveActivity } from "../lib/activity";
import { QuestionCard } from "../components/QuestionCard";
import { TopBar } from "../components/TopBar";
import { renderMarkdown, renderText } from "../lib/markdown";
import { reportMidTurn, reportPart, reportText } from "../lib/reports";
import { goBack, navigate } from "../lib/router";
import { AlreadyPostedError, deleteThread, getState, loadOlderMessages, loadThread, markRead, onMessageRemoved, sendMessage, setCurrentThread, setDraft, toast, updateThread, useStore, type ThreadLoad } from "../lib/store";
import { dayLabel, fullDateTime, sameDay, shortTime } from "../lib/time";
import type { MessageRouting } from "../lib/clientCaps";
import type { Activity, Attachment, EagentDelivery, EagentRoute, Message, Question, RelayReceipt, Thread, ThreadRelay } from "../lib/types";
import { ThreadSettingsPanel } from "../components/ThreadSettings";
import { SessionMark, StopSessionSheet } from "../components/Session";
import { ThreadArtifacts } from "./Artifacts";
import { InspectMessage } from "../components/InspectMessage";
import { useGrowingTextarea } from "../lib/useGrowingTextarea";
import { relayBlocked } from "../lib/inbox";
import { ThreadFiles } from "../components/ThreadFiles";
import { ThreadSearch, type ThreadItem as Item } from "../components/ThreadSearch";

const itemKey = (it: Item) => (it.kind === "message" ? it.m.id : it.q.id);

function groupedWith(a: Item | undefined, b: Item | undefined): boolean {
  if (!a || !b || a.kind !== "message" || b.kind !== "message") return false;
  if (a.m.sender !== b.m.sender || (a.m.origin || "") !== (b.m.origin || "")) return false;
  if (relayKind(a.m) !== relayKind(b.m)) return false;
  if (!sameDay(a.at, b.at)) return false;
  return Math.abs(new Date(b.at).getTime() - new Date(a.at).getTime()) < 3 * 60 * 1000;
}

export function ThreadScreen({ id, highlightQuestion, highlightMessage = null, settingsOpen = false }: { id: string; highlightQuestion: string | null; highlightMessage?: string | null; settingsOpen?: boolean }) {
  const thread = useStore((s) => s.threads[id]);
  const messages = useStore((s) => s.messages[id]);
  const questions = useStore((s) => s.threadQuestions[id]);
  const loaded = useStore((s) => s.threadLoaded[id]);
  const hasOlder = useStore((s) => s.hasOlder[id]);
  const error = useStore((s) => s.threadError[id]);
  const unreadMarker = useStore((s) => s.unreadMarker[id]);
  const [load, setLoad] = useState<ThreadLoad | null>(null);
  const [menu, setMenu] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const hasFiles = useStore(s => s.attachmentsEnabled) || messages?.some(m => m.attachments?.length);
  const [relayMenu, setRelayMenu] = useState(false);
  const [stopOpen, setStopOpen] = useState<false | "stop" | "archive">(false);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [viewing, setViewing] = useState<{ items: Attachment[]; index: number } | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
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
      if (e.defaultPrevented || e.isComposing || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return;
      if (sheetsOpen || document.querySelector('dialog[open], [role="dialog"]') || !findButton.current) return;
      e.preventDefault();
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
  const [focusedMessage, setFocusedMessage] = useState<Message | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const dividerRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [unseen, setUnseen] = useState(0);
  // Live mirror of atBottom for layout effects whose deps cannot include it
  // (re-running the scroll effect on every scroll update would fight the reader).
  const atBottomRef = useRef(true);
  const lastCount = useRef(0);
  const lastTail = useRef<string | null>(null);
  // Keyed to the oldest message, not the oldest item: an old question can
  // sit above the first loaded message and would otherwise hold the key.
  const restore = useRef<{ height: number; top: number; head: string | null } | null>(null);
  // Set by the composer before a send: your own message always comes into
  // view, however far up you had scrolled.
  const justSent = useRef(false);
  const initialised = useRef<string | null>(null);
  const activity = useLiveActivity(thread?.activity);
  const relay = threadRelay(thread);
  // The agent session behind this thread, while it runs, and its stop when
  // the agent offers one.
  const session = useStore((s) => s.live[id]);
  // A stop already on its way is not offered again, so the menus hold still
  // while the agent answers.
  const stopping = useStore((s) => !!s.stopping[id]);
  const stoppable = session?.stop && !stopping ? session : null;
  const receipts = relayReceipts(thread);
  const relayName = relay ? relayAgent(relay) : "";
  // Who runs the session and relays to that agent, by the thread's own name for it.
  const host = relayHost(thread);
  // Reply inserts a quote without losing the current draft.
  const composer = useRef<ComposerHandle | null>(null);

  useEffect(() => {
    let alive = true; setFocusedMessage(null);
    const unsubscribe = onMessageRemoved((thread, message) => { if (thread === id && message === highlightMessage) { alive = false; setFocusedMessage(null); } });
    if (highlightMessage) void api.getMessage(highlightMessage).then(r => {
      if (r.message.thread_id !== id) throw new Error("Message belongs to another thread.");
      if (alive) setFocusedMessage(r.message);
    }).catch(() => { if (alive) toast("This message is no longer available in this thread.", "error"); });
    return () => { alive = false; unsubscribe(); };
  }, [id, highlightMessage]);
  useLayoutEffect(() => {
    if (loaded && focusedMessage) {
      document.getElementById(`message-${focusedMessage.id}`)?.scrollIntoView({ block: "center" });
      setAtBottom(false);
    }
  }, [loaded, focusedMessage]);

  useEffect(() => {
    setCurrentThread(id);
    setLoad(null);
    initialised.current = null;
    lastTail.current = null;
    lastCount.current = 0;
    setUnseen(0);
    setAtBottom(true);
    atBottomRef.current = true;
    justSent.current = false;
    void loadThread(id).then(setLoad);
    return () => setCurrentThread(null);
  }, [id]);

  const retry = useCallback(() => {
    setLoad(null);
    void loadThread(id).then(setLoad);
  }, [id]);

  // Mark as read when viewing and new agent messages arrive while visible.
  useEffect(() => {
    if (!thread || !loaded) return;
    if (thread.unread_count > 0 && document.visibilityState === "visible") void markRead(id);
  }, [id, thread, loaded]);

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
      if (oldest !== undefined && q.created_at < oldest) {
        const ids = heldIds.current.ids;
        if (q.status === "pending" || q.id === highlightQuestion) ids.add(q.id);
        if (ids.has(q.id)) held.push(q);
        continue;
      }
      out.push({ kind: "question", at: q.created_at, q });
    }
    out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    held.sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
    return { items: out, held };
  }, [messages, questions, hasOlder, highlightQuestion]);

  // Where the "New" divider goes: before the first agent item after last_read_at.
  const newIndex = useMemo(() => {
    if (!unreadMarker) return -1;
    return items.findIndex((it) => it.at > unreadMarker && (it.kind === "question" || it.m.sender !== "user"));
  }, [items, unreadMarker]);

  // The document, not the sentinel: the sticky composer sits in flow after
  // the list, so the true bottom leaves the last bubble clear of it.
  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = document.scrollingElement;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  // Scroll management: stick to the bottom for appended items, hold the
  // anchor for prepended history, and never move on a shrink. A send always
  // wins: your own message comes into view however far up you had scrolled.
  useLayoutEffect(() => {
    if (!loaded) return;
    const el = document.scrollingElement;
    const head = messages?.[0]?.id ?? null;
    const tail = items.length ? itemKey(items[items.length - 1] as Item) : null;
    const stickToBottom = () => {
      justSent.current = false;
      scrollToBottom();
      atBottomRef.current = true;
      setAtBottom(true);
      setUnseen(0);
    };
    // The anchor restore belongs to the prepend: only spend it when the first
    // item changed. A live message that lands first is handled as an append
    // below and the restore waits for the history page. Your own send beats
    // the anchor: it wants the live end, not the restored position.
    if (restore.current && el && head !== restore.current.head) {
      if (justSent.current && tail !== null && tail !== lastTail.current) {
        restore.current = null;
        stickToBottom();
      } else {
        el.scrollTop = restore.current.top + (el.scrollHeight - restore.current.height);
        restore.current = null;
        lastTail.current = tail;
        lastCount.current = items.length;
      }
      return;
    }
    const appended = tail !== null && tail !== lastTail.current;
    if (initialised.current !== id) {
      initialised.current = id;
      lastTail.current = tail;
      lastCount.current = items.length;
      if (highlightQuestion || highlightMessage) return; // the selected item scrolls itself into view
      if (newIndex >= 0 && dividerRef.current) dividerRef.current.scrollIntoView({ block: "start" });
      else scrollToBottom();
      return;
    }
    if (appended) {
      if (atBottomRef.current || justSent.current) stickToBottom();
      else setUnseen((n) => n + Math.max(1, items.length - lastCount.current));
    }
    lastTail.current = tail;
    lastCount.current = items.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, loaded, id]);

  // Keep the agent's status bubble in view while the user is at the bottom.
  useLayoutEffect(() => {
    if (activity && atBottomRef.current && initialised.current === id) scrollToBottom();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activity?.text, !!activity]);

  const onScroll = useCallback(() => {
    const el = document.scrollingElement;
    // A sheet pins the body; the scroll it causes is not the reader moving.
    if (!el || sheetsOpen > 0) return;
    // When a phone lays the page out taller than the screen (a zoomed-out
    // page), scrollTop stops short of scrollHeight - clientHeight; measure
    // against the taller of the two so the true bottom still counts.
    const distance = el.scrollHeight - el.scrollTop - Math.max(el.clientHeight, window.innerHeight);
    const nearBottom = distance < 80;
    atBottomRef.current = nearBottom;
    setAtBottom(nearBottom);
    if (nearBottom) setUnseen(0);
  }, []);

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
      setUnseen(0);
      scrollToBottom();
    } else {
      justSent.current = false;
    }
  }, [scrollToBottom]);

  // A relay control or retry is an ordinary message: it shows
  // in the conversation (with its receipt), takes the same retry path, and
  // the host agent reads it like anything typed.
  const sendRelay = useCallback((text: string, routing?: MessageRouting): Promise<void> => {
    const key = newKey();
    const attempt = (): Promise<void> => {
      handleSending(true);
      return sendMessage(id, text, [], key, routing).catch((e) => {
        handleSending(false);
        toast(e instanceof Error ? e.message : "Could not send", "error", { label: "Retry", onClick: () => void attempt() });
      });
    };
    return attempt();
  }, [id, handleSending]);
  const sendCommand = useCallback((command: string) => void sendRelay(command), [sendRelay]);
  // A message that did not reach the agent goes again, as a new message for it.
  const retryReceipt = useCallback((m: Message) => void sendRelay(m.body, { route: "agent" }), [sendRelay]);
  const quoteReply = useCallback((line: string) => composer.current?.quote(line), []);
  const openViewer = useCallback((items: Attachment[], index: number) => setViewing({ items, index }), []);

  const goToFileMessage = (message: string) => {
    setFilesOpen(false);
    if (finding) closeFind();
    // A visible message is already available offline. Older messages use
    // the same standalone view as a deep link from a notification.
    const node = document.getElementById(`message-${message}`);
    if (!node) {
      navigate(`/t/${id}?m=${encodeURIComponent(message)}`);
      return;
    }
    requestAnimationFrame(() => {
      node.tabIndex = -1;
      node.focus({ preventScroll: true });
      node.scrollIntoView({ block: "center" });
    });
  };

  const loadOlder = async () => {
    const el = document.scrollingElement;
    if (!el || loadingOlder) return;
    setLoadingOlder(true);
    restore.current = { height: el.scrollHeight, top: el.scrollTop, head: messages?.[0]?.id ?? null };
    try {
      await loadOlderMessages(id);
    } catch {
      toast("Could not load older messages", "error");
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
        <TopBar title="Thread" backTo="/" />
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
  const who = thread?.title && thread.agent ? thread.agent : thread?.external_id ? <span style={{ fontFamily: "var(--mono)" }}>{thread.external_id}</span> : undefined;
  // The relay badge below names a relayed agent; this says the session runs.
  const subtitle = session ? (
    <span className="sub-session">
      {who}
      <SessionMark relay={null} stopping={stopping} />
    </span>
  ) : (
    who
  );

  return (
    <div className="page thread-page">
      {settingsOpen && <ThreadSettingsPanel thread={id} onClose={() => navigate(`/t/${id}`)} />}
      <TopBar
        title={
          <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, maxWidth: "100%" }}>
            <span style={{ minWidth: 0, flex: "0 1 auto", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</span>
            {thread?.muted && <IconBellOff style={{ width: 14, height: 14, color: "var(--text-3)", flex: "none" }} />}
          </span>
        }
        subtitle={subtitle}
        backTo="/"
        right={
          <>
            {thread && <ThreadArtifacts key={id} thread={id} onAvailable={setHasArtifacts} />}
            {hasFiles && (
              <button type="button" className="icon-btn thread-files-link" title="Files and images" aria-label="Files and images" onClick={() => setFilesOpen(true)}>
                <IconFolder aria-hidden />
              </button>
            )}
            <button
              ref={findButton}
              type="button"
              className="icon-btn"
              aria-label={finding ? "Close search" : "Find in thread"}
              aria-expanded={finding}
              title={finding ? "Close search" : "Find in thread (Ctrl/⌘ K)"}
              onClick={() => finding ? closeFind() : setSearchThread(id)}
            >
              {finding ? <IconClose /> : <IconSearch />}
            </button>
            <button type="button" className="icon-btn" aria-label="Settings" title="Thread settings" onClick={() => navigate(`/t/${id}?panel=settings`)}><IconSettings aria-hidden="true" /></button>
            <button type="button" className="icon-btn" aria-label="Thread options" onClick={() => setMenu(true)}><IconMore /></button>
          </>
        }
        below={finding ? (
          <ThreadSearch items={items} held={held} hasOlder={!!hasOlder} loading={loadingOlder} onEarlier={loadOlder} onMatch={setMatch} onClose={closeFind} />
        ) : thread ? (
          <>
            <ThreadDescription thread={thread} onRename={() => setRenaming(true)} />
            <MetaStrip thread={thread} lead={relay ? <><RelayBadge relay={relay} onOpen={() => setRelayMenu(true)} /><NotifyBell relay={relay} onSend={sendCommand} /></> : null} />
          </>
        ) : null}
      />
      <div ref={listRef} className="messages" onClick={copyCode}>
        {focusedMessage && !items.some(it => it.kind === "message" && it.m.id === focusedMessage.id) && <section aria-label="Selected archived message"><p>Selected message · {fullDateTime(focusedMessage.created_at)}</p><MessageBubble m={focusedMessage} grouped={false} showMeta={true} inspectThread={hasArtifacts ? thread : undefined} onOpen={(items, index) => setViewing({ items, index })} /><button className="btn small" onClick={() => navigate(`/t/${id}`)}>Return to recent conversation</button></section>}
        {held.map((q) => <QuestionCard key={q.id} q={q} searchHit={finding && match === q.id} highlight={highlightQuestion === q.id} />)}
        {hasOlder && (
          <button type="button" className="btn small" style={{ alignSelf: "center" }} disabled={loadingOlder} onClick={loadOlder}>
            {loadingOlder ? "Loading…" : "Load earlier messages"}
          </button>
        )}
        {!loaded && !error && (
          <>
            <div className="skeleton" style={{ height: 60, width: "70%" }} />
            <div className="skeleton" style={{ height: 40, width: "45%", alignSelf: "flex-end" }} />
            <div className="skeleton" style={{ height: 90, width: "80%" }} />
          </>
        )}
        {!loaded && error && (
          <div className="empty">
            <div className="glyph warn">
              <IconAlert />
            </div>
            <h2>Couldn't load this thread</h2>
            <p>{error}</p>
            <button type="button" className="btn primary" style={{ marginTop: 14 }} onClick={retry}>
              Try again
            </button>
          </div>
        )}
        {loaded && items.length === 0 && (
          <div className="empty">
            <h2>Nothing here yet</h2>
            <p>Messages from the agent will appear here, and you can reply below.</p>
          </div>
        )}
        {items.map((it, i) => {
          const prev = items[i - 1];
          const next = items[i + 1];
          const showDay = !prev || !sameDay(prev.at, it.at);
          const grouped = !showDay && groupedWith(prev, it);
          const showMeta = !groupedWith(it, next);
          return (
            <div key={itemKey(it)} style={{ display: "contents" }}>
              {showDay && <div className="day-divider">{dayLabel(it.at)}</div>}
              {i === newIndex && (
                <div ref={dividerRef} className="new-divider" aria-label="New messages">
                  New
                </div>
              )}
              {it.kind === "message" ? <MessageBubble m={it.m} searchHit={finding && match === it.m.id} grouped={grouped} showMeta={showMeta} inspectThread={hasArtifacts ? thread : undefined} onOpen={openViewer} receipt={receipts[it.m.id]} relayName={relayName} hostName={host} onRetry={retryReceipt} onReply={quoteReply} /> : <QuestionCard q={it.q} searchHit={finding && match === it.q.id} highlight={highlightQuestion === it.q.id} />}
            </div>
          );
        })}
        {activity && <ActivityBubble a={activity} blocked={relayBlocked(thread)} />}
        <div ref={bottomRef} />
      </div>
      {!finding && !atBottom && loaded && items.length > 0 && (
        <button
          type="button"
          className={`btn small jump-pill ${unseen > 0 ? "primary" : ""}`}
          onClick={() => {
            scrollToBottom("smooth");
            setUnseen(0);
          }}
          aria-label={unseen > 0 ? `${unseen} new messages, jump to latest` : "Jump to latest"}
        >
          <IconDown /> {unseen > 0 ? `${unseen} new` : "Latest"}
        </button>
      )}
      <Composer
        key={id}
        threadId={id}
        ended={sessionEnded(messages, questions, thread)}
        relay={relay}
        host={host}
        onSending={handleSending}
        onCommand={sendCommand}
        handle={composer}
      />
      {relayMenu && relay && <RelaySheet thread={id} relay={relay} onClose={() => setRelayMenu(false)} onSend={sendCommand} stopSession={stoppable ? { label: stoppable.stop?.label || "Stop session", onClick: () => { setRelayMenu(false); setStopOpen("stop"); } } : undefined} />}
      {stopOpen && stoppable && <StopSessionSheet session={stoppable} archive={stopOpen === "archive"} onClose={() => setStopOpen(false)} onArchived={() => { if (window.location.pathname === `/t/${id}`) goBack("/"); }} />}
      {viewing && <ImageViewer items={viewing.items} index={viewing.index} onClose={() => setViewing(null)} />}

      {filesOpen && <ThreadFiles thread={id} title={title} onClose={() => setFilesOpen(false)} onMessage={goToFileMessage} />}

      {menu && thread && (
        <Sheet onClose={() => setMenu(false)} label="Thread options">
          {hasFiles && (
            <button type="button" className="item" onClick={() => { setMenu(false); setFilesOpen(true); }}>
              <IconFolder /> Files and images
            </button>
          )}
          {relay && (
            <button type="button" className="item" onClick={() => { setMenu(false); setRelayMenu(true); }}>
              <IconTerminal /> {relayAgent(relay)} controls
            </button>
          )}
          <button type="button" className="item" onClick={() => { setMenu(false); setRenaming(true); }}>
            <IconEdit /> Rename
          </button>
          <button
            type="button"
            className="item"
            onClick={() => {
              setMenu(false);
              updateThread(id, { muted: !thread.muted }).then(() => toast(thread.muted ? "Notifications on for this thread" : "Thread muted")).catch((e) => toast(e.message, "error"));
            }}
          >
            {thread.muted ? <IconBell /> : <IconBellOff />} {thread.muted ? "Unmute" : "Mute notifications"}
          </button>
          <button
            type="button"
            className="item"
            onClick={() => {
              setMenu(false);
              const wasArchived = !!thread.archived_at;
              updateThread(id, { archived: !wasArchived })
                .then(() => {
                  if (wasArchived) toast("Thread restored");
                  else {
                    goBack("/");
                    toast("Thread archived", "info", { label: "Undo", onClick: () => void updateThread(id, { archived: false }) });
                  }
                })
                .catch((e) => toast(e.message, "error"));
            }}
          >
            <IconArchive /> {thread.archived_at ? "Unarchive" : "Archive"}
          </button>
          <button
            type="button"
            className="item"
            onClick={async () => {
              setMenu(false);
              try {
                await navigator.clipboard.writeText(thread.id);
                toast("Thread id copied");
              } catch {
                toast(thread.id);
              }
            }}
          >
            <IconCopy /> Copy thread id
          </button>
          {stoppable && (
            <button type="button" className="item danger" onClick={() => { setMenu(false); setStopOpen("stop"); }}>
              <IconStop /> {stoppable.stop?.label || "Stop session"}
            </button>
          )}
          {stoppable && !thread.archived_at && (
            <button type="button" className="item danger" onClick={() => { setMenu(false); setStopOpen("archive"); }}>
              <IconArchive /> Stop and archive
            </button>
          )}
          <button type="button" className="item danger" onClick={() => { setMenu(false); setConfirmDelete(true); }}>
            <IconTrash /> Delete thread
          </button>
        </Sheet>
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
      {renaming && thread && (
        <RenameSheet
          thread={thread}
          onClose={() => setRenaming(false)}
          onSave={(patch) => {
            setRenaming(false);
            if (Object.keys(patch).length === 0) return;
            updateThread(id, patch).catch((e) => toast(e.message, "error"));
          }}
        />
      )}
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
    if ((messages ?? []).some((m) => m.sender !== "user" && m.created_at > since)) return false;
    if ((questions ?? []).some((q) => q.created_at > since)) return false;
    return true;
  }
  return !!t && t.preview_sender === "system" && /session (ended|finished|stopped|was interrupted)|finished this session/i.test(t.preview);
}

// Reserved meta keys agents may set; rendered as compact chips under the title.
const metaChips: { key: string; alt?: string; icon: (p: React.SVGProps<SVGSVGElement>) => React.ReactElement; format?: (v: unknown) => string }[] = [
  { key: "host", alt: "hostname", icon: IconServer },
  { key: "cwd", icon: IconFolder, format: (v) => String(v).replace(/^\/(?:home|Users)\/[^/]+/, "~") },
  { key: "branch", icon: IconBranch },
  { key: "model", icon: IconCpu, format: (v) => String(v).split("/").pop() ?? String(v) },
  { key: "cost_usd", icon: IconCoins, format: (v) => (typeof v === "number" ? (v >= 1 ? `$${v.toFixed(2)}` : v > 0 ? `$${v.toFixed(3)}` : "$0") : String(v)) },
  { key: "tokens", icon: IconCpu, format: (v) => (typeof v === "number" ? `${v >= 1e6 ? (v / 1e6).toFixed(1) + "M" : v >= 1000 ? (v / 1000).toFixed(0) + "k" : v} tok` : String(v)) },
];

/** The reserved meta chips, after `lead` (the relay badge) when there is one. */
function MetaStrip({ thread, lead }: { thread: Thread; lead?: React.ReactNode }) {
  const chips = metaChips
    .flatMap((c) => {
      const raw = thread.meta[c.key] ?? (c.alt ? thread.meta[c.alt] : undefined);
      if (raw === undefined || raw === null || raw === "") return [];
      const text = c.format ? c.format(raw) : String(raw);
      let hint = `${c.key}: ${raw}`;
      // The folder chip is where the agent works now; when that has moved
      // away from the project it was started in, the hover text says so.
      const project = thread.meta.project;
      if (c.key === "cwd" && typeof project === "string" && project !== "" && project !== raw) hint += ` · project: ${project}`;
      return [{ key: c.key, icon: c.icon, text, hint }];
    });
  if (chips.length === 0 && !lead) return null;
  return (
    <div className="meta-strip">
      {lead}
      {chips.map((c) => {
        const Icon = c.icon;
        return (
          <span key={c.key} className="meta-chip" title={c.hint}>
            <Icon /> {c.text}
          </span>
        );
      })}
    </div>
  );
}

/** The thread's summary (`description`, falling back to its `summary` alias). */
function threadDescription(t: Thread): string {
  return (t.description || t.summary || "").trim();
}

/** The thread summary shown under the header: a single line by default with
 * a more/less toggle when it runs longer. Editing lives in the rename sheet
 * behind the one pencil; empty threads show an "Add a summary…" shortcut. */
function ThreadDescription({ thread, onRename }: { thread: Thread; onRename: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const textRef = useRef<HTMLSpanElement>(null);
  const desc = threadDescription(thread);
  useEffect(() => {
    setExpanded(false);
  }, [thread.id]);
  useEffect(() => {
    if (!desc) return;
    if (expanded) {
      setOverflowing(true);
      return;
    }
    const measure = () => {
      const el = textRef.current;
      setOverflowing(!!el && el.scrollWidth > el.clientWidth + 1);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [desc, expanded, thread.id]);
  const toggle = () => {
    if (overflowing) setExpanded((e) => !e);
  };
  return (
    <div style={{ padding: "0 12px 8px", maxWidth: 760, margin: "0 auto", display: "flex", alignItems: "center", flexWrap: "nowrap", gap: 4, minWidth: 0 }}>
      {desc ? (
        // Not a button: the summary can carry links, and a link cannot sit
        // inside one. A tap anywhere but a link still toggles; "more/less"
        // is the control for keyboards and screen readers.
        <div
          onClick={toggle}
          title={overflowing ? (expanded ? "Show less" : "Show more") : undefined}
          style={{ flex: 1, minWidth: 0, overflow: "hidden", textAlign: "left", cursor: overflowing ? "pointer" : "default", fontSize: 13, lineHeight: 1.4, color: "var(--text-2)", display: "flex", alignItems: expanded ? "flex-start" : "center", flexWrap: "nowrap", gap: 6 }}
        >
          <span
            ref={textRef}
            style={expanded ? { flex: 1, minWidth: 0, whiteSpace: "normal", overflowWrap: "break-word" } : { flex: 1, minWidth: 0, display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
          >
            <Linkified text={desc} />
          </span>
          {overflowing && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggle();
              }}
              aria-label={expanded ? "Collapse thread summary" : "Expand thread summary"}
              aria-expanded={expanded}
              style={{ flex: "none", color: "var(--text-3)", whiteSpace: "nowrap", lineHeight: 1.4 }}
            >
              {expanded ? "less " : "more "}
              <IconDown style={{ width: 12, height: 12, verticalAlign: -1, transform: expanded ? "rotate(180deg)" : undefined }} aria-hidden="true" />
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={onRename}
          style={{ flex: 1, background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer", fontSize: 13, color: "var(--text-3)", fontStyle: "italic" }}
        >
          Add a summary…
        </button>
      )}
      <button
        type="button"
        className="icon-btn"
        aria-label="Rename thread"
        title="Rename thread"
        onClick={onRename}
        style={{ flex: "none", alignSelf: "center", width: 28, height: 28, borderRadius: 8 }}
      >
        <IconEdit aria-hidden="true" style={{ width: 14, height: 14 }} />
      </button>
    </div>
  );
}

/** Title and summary. Agents keep both current as the work moves; anything
 * the user writes here is theirs and stays (the server pins it) until they
 * clear the field. Only a field the user changed is sent, so saving a new
 * title does not also freeze the summary. */
function RenameSheet({ thread, onClose, onSave }: { thread: Thread; onClose: () => void; onSave: (patch: { title?: string; description?: string }) => void }) {
  const initialTitle = thread.title;
  const initialDescription = thread.description || thread.summary || "";
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription);
  const titleMine = title.trim() !== initialTitle.trim() ? title.trim() !== "" : !!thread.title_pinned;
  const descriptionMine = description.trim() !== initialDescription.trim() ? description.trim() !== "" : !!thread.description_pinned;
  const note = (mine: boolean, what: string) => (mine ? `Yours: the agent leaves this ${what} alone. Clear it to hand it back.` : `The agent keeps this ${what} current. Write your own and it stays.`);
  return (
    <Sheet onClose={onClose} label="Rename thread">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const patch: { title?: string; description?: string } = {};
          if (title.trim() !== initialTitle.trim()) patch.title = title.trim();
          if (description.trim() !== initialDescription.trim()) patch.description = description.trim();
          onSave(patch);
        }}
        style={{ padding: "4px 6px" }}
      >
        <div className="field">
          <label htmlFor="rename">Thread title</label>
          <input id="rename" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
          <div className="help">{note(titleMine, "title")}</div>
        </div>
        <div className="field">
          <label htmlFor="rename-desc">Summary</label>
          <textarea
            id="rename-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={2000}
            placeholder="What is this thread about?"
          />
          <div className="help">{note(descriptionMine, "summary")}</div>
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            Save
          </button>
        </div>
      </form>
    </Sheet>
  );
}

/** Bodies taller than this collapse behind "Show all" so one log dump does not bury the thread. */
const collapseAt = 520;

type BubbleProps = {
  m: Message;
  grouped: boolean;
  showMeta: boolean;
  inspectThread?: Thread;
  onOpen: (images: Attachment[], index: number) => void;
  /** In a relay thread: what the host agent knows about this message of the user's. */
  receipt?: RelayReceipt;
  /** The relayed agent's name ("Codex"), for receipts. */
  relayName?: string;
  /** The host agent's name (the thread's agent), for receipts. */
  hostName?: string;
  onRetry?: (m: Message) => void;
  onReply?: (quote: string) => void;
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
        {open && <div className="relay-text" dangerouslySetInnerHTML={{ __html: html }} />}
      </div>
      <div className="message-footer">
        {showMeta && (
          <div className="msg-meta" title={fullDateTime(m.created_at)}>
            {via && <span>via {via}</span>}
            <span>{shortTime(m.created_at)}</span>
          </div>
        )}
        <div className="message-actions">
          <CopyButton text={text} className="message-action" label="Copy message" />
          {inspectThread && <InspectMessage message={m} thread={inspectThread} />}
        </div>
      </div>
    </div>
  );
}

const metaText = (v: unknown) => (typeof v === "string" ? v : "");

/** The first line worth reading, without markdown markers: "Shipped lava; sky next". */
function leadLine(body: string): string {
  for (const raw of body.split("\n")) {
    const line = raw
      .replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|>\s*|\d+[.)]\s+)/, "")
      .replace(/[*`]+/g, "")
      .replace(/^(_{1,3})(.+)\1$/, "$2")
      .replace(/\s+/g, " ")
      .trim();
    if (line && !/^(`{3,}|~{3,})/.test(raw.trim())) return line;
  }
  return "";
}

/** Quote the selected passage only when both ends are inside this message.
 * Otherwise use the rendered lead line, keeping identifiers and filenames intact. */
function ReplyButton({ onReply, fallback, label }: { onReply: (quote: string) => void; fallback: string; label: string }) {
  const reply = (button: HTMLButtonElement) => {
    const body = button.closest(".msg")?.querySelector<HTMLElement>(".body");
    const selection = window.getSelection();
    const selected = body && selection && body.contains(selection.anchorNode) && body.contains(selection.focusNode)
      ? selection.toString().trim()
      : "";
    // A code block's header contains its language and a Copy control.
    const first = body?.firstElementChild;
    const rendered = first?.matches(".code-block") ? first.querySelector("pre")?.innerText : body?.innerText;
    const source = selected || rendered?.trim().split("\n", 1)[0] || fallback;
    const chars = Array.from(source.replace(/\s+/g, " ").trim());
    if (!chars.length) return;
    if (selected) selection?.removeAllRanges();
    onReply(chars.length > 120 ? chars.slice(0, 119).join("").trimEnd() + "…" : chars.join(""));
  };
  return (
    <button
      type="button"
      className="message-action labeled"
      aria-label={label}
      title="Reply to the message or selected text"
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => reply(e.currentTarget)}
    >
      <IconReply aria-hidden="true" /> Reply
    </button>
  );
}

/** "45s", "4m", "1h 5m". */
function shortDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 60)}h`;
}

/** "4m · 23 tool calls · interrupted". */
function reportStats(meta: Record<string, unknown>): string {
  if (reportMidTurn(meta)) return "while working";
  const parts: string[] = [];
  if (typeof meta.duration_ms === "number" && meta.duration_ms > 0) parts.push(shortDuration(meta.duration_ms));
  if (typeof meta.tools === "number" && meta.tools > 0) parts.push(`${meta.tools} tool call${meta.tools === 1 ? "" : "s"}`);
  if (meta.interrupted === true) parts.push("interrupted");
  return parts.join(" · ");
}

/** The relayed agent's own final message for one turn, verbatim: folded to
 * a line until tapped, and quotable into the composer with Reply. */
function RelayReportBubble({ m, grouped, showMeta, inspectThread, onReply, searchHit }: BubbleProps) {
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => { if (searchHit) setOpen(true); }, [searchHit]);
  const ref = useRef<HTMLDivElement>(null);
  // A report too long for one post comes as several; each card says which
  // part it is, so the body's own closing marker is not shown again.
  const part = reportPart(m.meta);
  const text = reportText(m.body, part);
  const html = useMemo(() => (open ? renderMarkdown(text) : ""), [open, text]);
  const who = agentName(metaText(m.meta.agent) || metaText(m.meta.relay));
  const stats = reportStats(m.meta);
  const line = leadLine(text);
  const collapse = () => {
    setOpen(false);
    requestAnimationFrame(() => ref.current?.scrollIntoView({ block: "nearest" }));
  };
  return (
    <div ref={ref} id={`message-${m.id}`} className={`msg agent relay-report ${m.importance === "important" ? "important" : ""} ${grouped ? "grouped" : ""}`}>
      {m.importance === "important" && <span className="important-chip">Important</span>}
      <div className={`report-card ${open ? "open" : ""}`}>
        <button type="button" className="report-toggle" aria-expanded={open} onClick={() => (open ? collapse() : setOpen(true))}>
          <span className="report-head">
            <span className="report-title">{who}&rsquo;s report</span>
            {part && <span className="report-part">part {part.part} of {part.parts}</span>}
            {stats && <span className={`report-stats${m.meta.interrupted === true ? " interrupted" : ""}`}>{stats}</span>}
            <IconChevron className="relay-chevron" aria-hidden="true" />
          </span>
          {!open && line && <span className="report-line">{line}</span>}
        </button>
        {open && <div className="md body report-body" dangerouslySetInnerHTML={{ __html: html }} />}
        {open && (
          <button type="button" className="show-less" onClick={collapse}>
            Show less
          </button>
        )}
      </div>
      <div className="message-footer">
        {showMeta && (
          <div className="msg-meta" title={fullDateTime(m.created_at)}>
            <span>{shortTime(m.created_at)}</span>
          </div>
        )}
        <div className="message-actions">
          {onReply && line && <ReplyButton onReply={onReply} fallback={line} label={`Reply to ${who}'s report`} />}
          <CopyButton text={text} className="message-action" label={part ? `Copy part ${part.part} of ${part.parts}` : "Copy report"} />
          {inspectThread && <InspectMessage message={m} thread={inspectThread} />}
        </div>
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

/** A snapshot of the relayed agent's terminal, as it looked: no wrapping. */
function RelayScreenBubble({ m, grouped, showMeta, inspectThread }: BubbleProps) {
  const text = useMemo(() => screenText(m.body), [m.body]);
  const who = agentName(metaText(m.meta.agent) || metaText(m.meta.relay));
  return (
    <div id={`message-${m.id}`} className={`msg agent relay-screen ${grouped ? "grouped" : ""}`}>
      <div className="screen-card">
        <div className="screen-head">
          <IconTerminal aria-hidden="true" />
          <span className="screen-label">Screen</span>
          <span className="screen-who">{who}</span>
          <CopyButton text={text} className="message-action" label="Copy screen" />
        </div>
        <pre className="screen-text" tabIndex={0} aria-label={`${who}'s screen`}>
          {text}
        </pre>
      </div>
      <div className="message-footer">
        {showMeta && (
          <div className="msg-meta" title={fullDateTime(m.created_at)}>
            <span>{shortTime(m.created_at)}</span>
          </div>
        )}
        {inspectThread && (
          <div className="message-actions">
            <InspectMessage message={m} thread={inspectThread} />
          </div>
        )}
      </div>
    </div>
  );
}

/** Under the user's own message in a relay thread: where it got to. */
function Receipt({ m, status, agent, host, onRetry }: { m: Message; status: RelayReceipt; agent: string; host: string; onRetry?: (m: Message) => void }) {
  const [retried, setRetried] = useState(false);
  const who = agent || "The agent";
  // The receipt state "eagent" is protocol: the host kept the message.
  const text = { sent: `→ ${who}`, delivered: `✓ ${who} has it`, held: "Held for the end of its turn", eagent: `Kept for ${host || "the host"}`, failed: "Not delivered" }[status];
  const canRetry = status === "failed" && !!onRetry && m.body.trim() !== "";
  return (
    <span className={`receipt ${status}`}>
      {text}
      {canRetry &&
        (retried ? (
          " · Sent again"
        ) : (
          <>
            {" · "}
            <button
              type="button"
              className="receipt-retry"
              onClick={() => {
                setRetried(true);
                onRetry(m);
              }}
            >
              Retry
            </button>
          </>
        ))}
    </span>
  );
}

function TranscriptBubble({ m, grouped, showMeta, inspectThread, onOpen, receipt, relayName, hostName, onRetry, onReply, searchHit }: BubbleProps) {
  const html = useMemo(() => (m.format === "markdown" ? renderMarkdown(m.body) : renderText(m.body)), [m.format, m.body]);
  const kind = typeof m.meta.kind === "string" ? m.meta.kind : "";
  const via = typeof m.meta.via === "string" ? m.meta.via : "";
  const attachments = m.attachments ?? [];
  const hasMedia = attachments.some((a) => a.kind === "image");
  const hasBody = m.body.trim().length > 0;
  const mirrored = m.sender === "user" && m.origin === "token";
  const bodyRef = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    setTall(el.scrollHeight > collapseAt + 80);
  }, [html]);
  useLayoutEffect(() => { if (searchHit && tall) setExpanded(true); }, [searchHit, tall]);
  const collapsed = tall && !expanded;
  const collapse = () => {
    setExpanded(false);
    requestAnimationFrame(() => bodyRef.current?.closest(".msg")?.scrollIntoView({ block: "start" }));
  };
  return (
    <div id={`message-${m.id}`} className={`msg ${m.sender} ${m.importance === "important" ? "important" : ""} ${grouped ? "grouped" : ""} ${mirrored ? "mirrored" : ""}`}>
      {m.importance === "important" && <span className="important-chip">Important</span>}
      <div className={`bubble ${m.sender === "system" ? "" : "md"} ${hasMedia ? "has-media" : ""} ${collapsed ? "collapsed" : ""}`}>
        {hasBody && <div ref={bodyRef} className={`${m.sender === "system" ? "" : "md"} body`} dangerouslySetInnerHTML={{ __html: html }} />}
        {attachments.length > 0 && <AttachmentList items={attachments} onOpen={onOpen} />}
        {tall && !expanded && (
          <button type="button" className="show-all" onClick={() => setExpanded(true)}>
            Show all
          </button>
        )}
        {tall && expanded && (
          <button type="button" className="show-less" onClick={collapse}>
            Show less
          </button>
        )}
      </div>
      <div className="message-footer">
      {m.sender === "user" && receipt && <Receipt m={m} status={receipt} agent={relayName ?? ""} host={hostName ?? ""} onRetry={onRetry} />}
      {showMeta && (
        <div className="msg-meta" title={fullDateTime(m.created_at)}>
          {kind === "notification" && <span>needs attention</span>}
          {mirrored && <span>from the terminal</span>}
          {!mirrored && via && <span>via {via}</span>}
          <span>{shortTime(m.created_at)}</span>
        </div>
      )}
      <div className="message-actions">
        {onReply && m.sender === "agent" && (hasBody || attachments.length > 0) && (
          <ReplyButton onReply={onReply} fallback={hasBody ? m.body : attachments.map((a) => a.filename).join(", ")} label="Reply to message" />
        )}
        {hasBody && <CopyButton text={m.body} className="message-action" label="Copy message" />}
        {inspectThread && <InspectMessage message={m} thread={inspectThread} />}
      </div>
      </div>
    </div>
  );
}

/** The agent's live status: "running tests…" with a timer once it has taken a while. */
function ActivityBubble({ a, blocked }: { a: Activity; blocked?: boolean }) {
  const elapsed = useElapsed(a.since);
  if (a.kind === "waiting") {
    // A relayed agent stopped on its screen waits on the user to look: it
    // reads like a question waiting, not like an agent at rest.
    return <div className={`activity-waiting${blocked ? " blocked" : ""}`} role="status" aria-live="polite">{a.text === "Waiting for your next message" ? "Ready for your message" : a.text}</div>;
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

/** What the thread can ask of its composer. */
type ComposerHandle = { quote: (line: string) => void };

function Composer({ threadId, ended, relay, host, onSending, onCommand, handle }: { threadId: string; ended: boolean; relay: ThreadRelay | null; host: string; onSending: (sending: boolean) => void; onCommand: (command: string) => void; handle: React.MutableRefObject<ComposerHandle | null> }) {
  const attachmentsEnabled = useStore((s) => s.attachmentsEnabled);
  const connection = useStore((s) => s.connection);
  const draft = useStore((s) => s.drafts[threadId] ?? "");
  const [text, setText] = useState(draft);
  // Keep one complete, editable Markdown draft for storage, retry and send.
  // Only the prefix inserted by Reply gets a separate preview while composing.
  const [quote, setQuote] = useState("");
  const prefix = quote ? `> ${quote}\n\n` : "";
  const replyText = text.slice(prefix.length);
  const [busy, setBusy] = useState(false);
  const [uploads, setUploads] = useState<PendingUpload[]>([]);
  const [dragging, setDragging] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const draftTimer = useRef<number | undefined>(undefined);
  const textNow = useRef(text);
  const revision = useRef(0);
  const previews = useRef(new Set<string>());
  // One key per composed payload: a retry after a lost response cannot
  // double-post, and an edited reply gets a fresh key so it is not mistaken
  // for a replay of the old text.
  const keyed = useRef<{ payload: string; key: string } | null>(null);
  const sendRef = useRef<(delivery: EagentDelivery | undefined, retryKey: string) => void>(() => {});
  const touch = useMemo(() => isTouch(), []);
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
  const [route, setRoute] = useState<EagentRoute | null>(null);
  const toAgent = live && route !== "eagent";
  const [sendMenu, setSendMenu] = useState(false);
  // Keep the recipient visible even after the placeholder disappears.
  const [routeOpen, setRouteOpen] = useState(false);
  const routeRef = useRef<HTMLDivElement>(null);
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
    setRoute(r);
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

  // Toasts and the jump pill sit above the composer, whatever its height.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const apply = () => document.documentElement.style.setProperty("--composer-h", `${el.offsetHeight}px`);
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
    if (getState().threads[threadId]) setDraft(threadId, textNow.current);
  }, [threadId]);
  useEffect(() => {
    const urls = previews.current;
    window.addEventListener("pagehide", flushDraft);
    document.addEventListener("visibilitychange", flushDraft);
    return () => {
      window.removeEventListener("pagehide", flushDraft);
      document.removeEventListener("visibilitychange", flushDraft);
      flushDraft();
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, [flushDraft]);

  useGrowingTextarea(ref, replyText);

  const update = (value: string) => {
    revision.current++;
    textNow.current = value;
    setText(value);
    window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(flushDraft, 300);
  };

  // Focus during the user gesture so mobile keyboards open. Move the
  // caret after React commits the new textarea value.
  const focusReply = (start?: number, end?: number) => {
    ref.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      const el = ref.current;
      if (el && document.activeElement === el) el.setSelectionRange(start ?? el.value.length, end ?? el.value.length);
    });
  };
  useLayoutEffect(() => {
    handle.current = {
      quote: (line) => {
        setQuote(line);
        update(`> ${line}\n\n${replyText}`);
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
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const previewURL = file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
      if (previewURL) previews.current.add(previewURL);
      setUploads((cur) => [...cur, { key, file, previewURL, progress: 0, attachment: null, error: null }]);
      api
        .uploadAttachment(threadId, file, (fraction) => setUploads((cur) => cur.map((u) => (u.key === key ? { ...u, progress: fraction } : u))))
        .then((attachment) => setUploads((cur) => cur.map((u) => (u.key === key ? { ...u, attachment, progress: 1 } : u))))
        .catch((e) => {
          const message = e instanceof Error ? e.message : "Upload failed";
          setUploads((cur) => cur.map((u) => (u.key === key ? { ...u, error: message } : u)));
          toast(message, "error");
        });
    }
  };

  const releasePreview = (upload: PendingUpload) => {
    if (upload.previewURL && previews.current.delete(upload.previewURL)) URL.revokeObjectURL(upload.previewURL);
  };
  const removeUpload = (key: string) => {
    const remove = uploads.find((u) => u.key === key);
    if (remove) releasePreview(remove);
    setUploads((cur) => cur.filter((u) => u.key !== key));
  };

  const uploading = uploads.some((u) => !u.attachment && !u.error);
  const ready = uploads.filter((u) => u.attachment);
  const offline = connection === "offline";
  const canSend = !busy && !uploading && (replyText.trim().length > 0 || ready.length > 0);

  const send = async (delivery?: EagentDelivery, retryKey?: string) => {
    const body = text.trim();
    if (!canSend) return;
    const ids = ready.map((u) => (u.attachment as Attachment).id);
    // Only what the user chose goes along; a timed send is for the agent.
    const routing: MessageRouting | undefined = live ? { route: delivery ? "agent" : route, delivery: delivery ?? null } : undefined;
    const recipient = toAgent ? relay?.target || agent : host;
    const payload = JSON.stringify([body, ids, recipient, routing?.route ?? null, routing?.delivery ?? null]);
    // The Retry toast belongs only to the failed request. It must never
    // submit different text, a new attachment, or a changed recipient.
    if ((delivery && !toAgent) || (retryKey && (keyed.current?.key !== retryKey || keyed.current.payload !== payload))) {
      toast("Your draft changed. Review it before sending.");
      return;
    }
    if (!keyed.current || keyed.current.payload !== payload) keyed.current = { payload, key: newKey() };
    const { key } = keyed.current;
    const sentRevision = revision.current;
    flushDraft();
    setBusy(true);
    onSending(true);
    try {
      await sendMessage(threadId, body, ids, key, routing);
      keyed.current = null;
      // The composer stays editable on a slow connection. Acknowledging one
      // message must not discard a follow-up or any files added meanwhile.
      if (sentRevision === revision.current) {
        setRoute((current) => current === route ? null : current);
        textNow.current = "";
        setText("");
        setQuote("");
        if (getState().drafts[threadId] === text) setDraft(threadId, "");
      }
      const sentKeys = new Set(ready.map((u) => u.key));
      for (const upload of ready) releasePreview(upload);
      setUploads((cur) => cur.filter((u) => !sentKeys.has(u.key)));
    } catch (e) {
      if (e instanceof AlreadyPostedError) {
        // The earlier attempt did land; what is typed now is a new message.
        // Keep the send armed so the posted message still scrolls into view.
        keyed.current = null;
        toast(e.message, "error");
      } else {
        onSending(false);
        toast(e instanceof Error ? e.message : "Could not send", "error", { label: "Retry", onClick: () => sendRef.current(delivery, key) });
      }
    } finally {
      setBusy(false);
      if (document.activeElement === document.body) ref.current?.focus();
    }
  };
  sendRef.current = (delivery, retryKey) => {
    if (ref.current) void send(delivery, retryKey);
  };

  const startPress = () => {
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
      className={`composer-wrap ${dragging ? "dragging" : ""}`}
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
      {quote && (
        <div className="reply-preview" role="group" aria-label="Quoted message">
          <IconReply aria-hidden="true" />
          <span id="quoted-text" role="status">{quote}</span>
          <button type="button" aria-label="Edit quote" title="Edit quote" onClick={() => { setQuote(""); focusReply(2, 2 + quote.length); }}>
            <IconEdit aria-hidden="true" />
          </button>
          <button type="button" aria-label="Remove quote" title="Remove quote" onClick={() => { setQuote(""); update(replyText); focusReply(); }}>
            <IconClose aria-hidden="true" />
          </button>
        </div>
      )}
      <UploadTray items={uploads} onRemove={removeUpload} />
      {ended && <div className="composer-note">This session has ended. Your reply is kept here for the next one.</div>}
      {live && (
        <div className="composer-routing">
          <div className="route-picker" ref={routeRef} onKeyDown={routeKey}>
            <button
              type="button" className="route-pip" aria-label={`To ${toAgent ? agent : host}. Change who gets it`}
              aria-haspopup="menu" aria-expanded={routeOpen} onClick={() => setRouteOpen(open => !open)}
            >
              <Avatar name={toAgent ? agent : host} small />
              <span>To <strong>{toAgent ? agent : host}</strong></span>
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
          {toAgent && (
            <button type="button" className="delivery-options" disabled={!canSend} aria-haspopup="dialog" onClick={() => setSendMenu(true)}>
              <IconClock aria-hidden="true" /> Send options
            </button>
          )}
        </div>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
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
        <div className={`composer-field${working ? " with-stop" : ""}`}>
          <textarea
            ref={ref}
            rows={1}
            placeholder={offline ? "Offline. Your reply is kept until you're back." : live ? `Message ${toAgent ? agent : host}…` : "Reply to the agent…"}
            value={replyText}
            aria-label="Message"
            aria-describedby={quote ? "quoted-text" : undefined}
            enterKeyHint={touch ? "enter" : "send"}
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
              if (e.key === "Enter" && !e.shiftKey && (e.metaKey || e.ctrlKey || !touch)) {
                e.preventDefault();
                void send();
              }
            }}
          />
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
        <button
          type="submit"
          className="send-btn"
          aria-label={toAgent ? `Send to ${agent}` : live ? `Send to ${host}` : "Send"}
          aria-description={toAgent ? "Hold or right-click to interrupt it or wait for its turn" : undefined}
          disabled={!canSend}
          aria-busy={busy || uploading}
          onKeyDown={() => { suppressClick.current = false; }}
          onPointerDown={startPress}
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

function isTouch(): boolean {
  return window.matchMedia("(pointer: coarse)").matches;
}
