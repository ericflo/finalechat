import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { listenForDrag } from "../lib/drag";
import { inView, otherAttention, quickThreads, rowState, sessionHints, threadSummary, threadTitle, type SessionHint } from "../lib/inbox";
import { goBack, navigate } from "../lib/router";
import { getState, useDraftPreview, useStore } from "../lib/store";
import { lastReadingEntry, previousThread } from "../lib/threadPlace";
import { compactTime, serverNow, useNow } from "../lib/time";
import { sheetsOpen } from "./Common";
import { IconBack, IconBellOff, IconChevron, IconSearch } from "./Icons";
import { SessionLabel } from "./SessionMatch";
import "./back-button.css";

export type BackSwitcher = { current: string; open: () => void };

type Pull = {
  top: number;
  left: number;
  ids: string[];
  hints: Map<string, SessionHint>;
  moreUnread: number;
  previous?: string;
  selected: number;
};

const step = 52;

function recent(current: string, x: number, y: number): Pull {
  const { threads, live } = getState();
  const previous = previousThread(current)?.thread;
  const now = serverNow();
  const top = y + 38;
  const bottom = visualViewport ? visualViewport.offsetTop + visualViewport.height : innerHeight;
  const count = Math.max(0, Math.min(9, Math.floor((bottom - top - 22) / step) - 1));
  // Snapshot the choices. A new event can update a preview but must
  // never redirect a release to a different conversation.
  const choices = quickThreads(Object.values(threads), current, previous, now, live);
  const visible = choices.slice(0, count);
  const moreUnread = choices.slice(count).filter(t => inView(t, "unread", now)).length;
  return {
    ids: visible.map(t => t.id), hints: sessionHints(visible), moreUnread,
    previous, top, left: Math.min(x + 26, innerWidth - 246), selected: -1,
  };
}

function pick(id: string) {
  const { threads, pending } = getState();
  const thread = threads[id];
  if (!thread || thread.archived_at) return;
  const question = pending.find(q => q.thread_id === id);
  const resumeFrom = question || thread.pending_questions || thread.unread_count ? undefined : lastReadingEntry(id);
  navigate(`/t/${id}${question ? `?q=${question.id}` : ""}`, { resumeFrom });
}

export function BackButton({ to, switcher }: { to: string; switcher?: BackSwitcher }) {
  if (switcher && to === "/") return <InboxBack switcher={switcher} />;
  return <BackControl to={to} switcher={switcher} />;
}

function InboxBack({ switcher }: { switcher: BackSwitcher }) {
  const threads = useStore(s => s.threads);
  const live = useStore(s => s.live);
  const total = useStore(s => s.inboxCursor ? s.counts.attention : 0);
  const now = useNow();
  const attention = useMemo(() => otherAttention(threads, switcher.current, now, live, total),
    [threads, switcher.current, now, live, total]);
  return <BackControl to="/" switcher={switcher} attention={attention} />;
}

function BackControl({ to, switcher, attention }: { to: string; switcher?: BackSwitcher; attention?: ReturnType<typeof otherAttention> }) {
  const count = attention?.count ?? 0;
  const summary = count ? `${count} other ${count === 1 ? "thread needs" : "threads need"} attention. ` : "";
  const destination = to.startsWith("/settings") ? "Settings" : to.startsWith("/saved") ? "Saved messages"
    : to === "/board" ? "Watchlist" : to === "/search" ? "Message search" : to.startsWith("/t/") ? "Thread" : "Inbox";
  const [pull, setPull] = useState<Pull>();
  const handled = useRef(false);
  const stop = useRef<() => void>(undefined);
  useLayoutEffect(() => () => stop.current?.(), []);

  const start = (down: PointerEvent) => {
    if (!down.isPrimary) return;
    handled.current = false;
    if (!switcher || down.button) return;
    const { clientX: x, clientY: y } = down;
    const canPull = down.pointerType !== "mouse" && innerHeight >= 320 && (visualViewport?.scale ?? 1) <= 1;
    let menu: Pull | undefined;
    const cancel = () => {
      handled.current = true;
      stop.current?.();
      setPull(undefined);
    };
    const timer = window.setTimeout(() => {
      cancel();
      if (!sheetsOpen) switcher.open();
    }, 480);
    const move = (e: PointerEvent) => {
      const dx = e.clientX - x;
      const dy = e.clientY - y;
      if (!menu) {
        if (Math.hypot(dx, dy) < 12) return;
        if (!canPull || dy < Math.abs(dx) || sheetsOpen) return cancel();
        window.clearTimeout(timer);
        handled.current = true;
        menu = recent(switcher.current, x, y);
      }
      const index = Math.floor((e.clientY - menu.top) / step);
      const selected = dx > 92 || index < 0 || index > menu.ids.length ? -1 : index;
      if (menu.selected === selected && selected !== -1) return;
      menu = { ...menu, selected };
      setPull(menu);
    };
    const detach = listenForDrag(down, move, e => {
      if (menu) move(e);
      stop.current?.();
      setPull(undefined);
      if (!menu || menu.selected < 0 || sheetsOpen) return;
      const id = menu.ids[menu.selected];
      if (id) pick(id);
      else switcher.open();
    }, cancel, { allowScroll: true });
    stop.current = () => {
      window.clearTimeout(timer);
      detach();
      stop.current = undefined;
    };
  };

  return (
    <>
      <button type="button" className="icon-btn" aria-label="Back"
        title={switcher ? `${destination} · Hold to switch threads` : destination}
        data-pull-threads={switcher ? "" : undefined}
        aria-description={switcher ? summary + "Pull down to switch threads. Hold or press Alt and Down Arrow for the full list." : undefined}
        aria-keyshortcuts={switcher ? "Alt+ArrowDown" : undefined}
        onPointerDown={e => start(e.nativeEvent)}
        onContextMenu={e => {
          if (!switcher) return;
          e.preventDefault();
          if (handled.current) return;
          stop.current?.();
          handled.current = true;
          switcher.open();
        }}
        onClick={e => {
          if (e.detail && handled.current) return;
          goBack(to);
        }}>
        <IconBack />
        {count > 0 && <span className="back-count" aria-hidden data-pending={attention?.needsReply || undefined}>
          {count > 99 ? "99+" : count}
        </span>}
      </button>
      {pull && createPortal(<QuickSwitch {...pull} />, document.body)}
    </>
  );
}

function QuickSwitch({ top, left, ids, hints, moreUnread, previous, selected }: Pull) {
  const active = selected >= 0;
  return (
    <div className="quick-switch" aria-hidden>
      <div className="quick-picks" style={{ top, left, width: Math.min(336, innerWidth - left - 10) }}>
        <div className="quick-hint">{active ? "Release to open · Slide right to cancel" : "Release to cancel"}</div>
        {active && <div className="quick-cursor" style={{ height: step, transform: `translateY(${selected * step}px)` }} />}
        {ids.map((id, i) => <div key={id} className="quick-pick" data-selected={i === selected || undefined} style={{ height: step }}>
          <QuickRow id={id} previous={id === previous} hint={hints.get(id)} />
        </div>)}
        <div className="quick-pick quick-all" data-selected={selected === ids.length || undefined} style={{ height: step }}>
          <IconSearch /> All threads {moreUnread > 0 && <small>{moreUnread} more unread</small>} <IconChevron />
        </div>
      </div>
    </div>
  );
}

function QuickRow({ id, previous, hint }: { id: string; previous: boolean; hint?: SessionHint }) {
  const t = useStore(s => s.threads[id]);
  const pending = useStore(s => s.pending.find(q => q.thread_id === id));
  const live = useStore(s => s.live);
  const draft = useDraftPreview(id);
  if (!t || t.archived_at) return <small>Thread unavailable</small>;
  const state = rowState(t, serverNow(), live);
  const status = pending?.prompt || ((state === "working" || state === "needs-you") && t.activity?.text);
  return <>
    <div>
      <strong dir="auto">{threadTitle(t)}</strong>
      {hint && <SessionLabel hint={hint} />}
      {t.muted && <IconBellOff />}
      {t.unread_count > 0 && <span className="unread-count">{t.unread_count > 99 ? "99+" : t.unread_count}</span>}
      <small>{previous ? "Previous" : compactTime(t.last_activity_at)}</small>
    </div>
    <div>
      {state === "working" && <i className="dot" />}
      {state === "needs-you" && <b>Needs you</b>}
      {!status && draft && <b>{draft.label}</b>}
      <bdi>{status || draft?.text || t.preview || threadSummary(t) || t.agent}</bdi>
    </div>
  </>;
}
