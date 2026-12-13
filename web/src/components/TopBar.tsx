import { useEffect, useRef, useState, type ReactNode } from "react";
import { goBack } from "../lib/router";
import { loadInbox, retryConnection, useStore } from "../lib/store";
import { IconBack, IconRefresh } from "./Icons";

function BackButton({ to, onHold }: { to: string; onHold?: () => void }) {
  const destination = to.startsWith("/settings") ? "Settings" : to.startsWith("/saved") ? "Saved messages"
    : to === "/board" ? "Watchlist" : to === "/search" ? "Message search" : to.startsWith("/t/") ? "Thread" : "Inbox";
  const timer = useRef<number | undefined>(undefined);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const held = useRef(false);
  const cancel = () => {
    origin.current = null;
    window.clearTimeout(timer.current);
  };
  useEffect(() => cancel, []);
  const open = () => {
    cancel();
    held.current = true;
    onHold?.();
  };
  return (
    <button
      type="button" className="icon-btn" aria-label="Back"
      title={onHold ? `${destination} · Hold to switch threads` : destination}
      aria-description={onHold ? "Hold or press Alt and Down Arrow to switch threads" : undefined}
      aria-keyshortcuts={onHold ? "Alt+ArrowDown" : undefined}
      onPointerDown={e => {
        held.current = false;
        cancel();
        if (!onHold || !e.isPrimary || e.button !== 0) return;
        origin.current = { x: e.clientX, y: e.clientY };
        timer.current = window.setTimeout(open, 480);
      }}
      onPointerMove={e => {
        const start = origin.current;
        if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onContextMenu={e => {
        if (!onHold) return;
        e.preventDefault();
        if (!held.current) open();
      }}
      onKeyDown={() => { held.current = false; }}
      onClick={e => {
        // A long press can also synthesize a click on release.
        if (held.current && e.detail > 0) return;
        goBack(to);
      }}
    >
      <IconBack />
    </button>
  );
}

type TopBarProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  backTo?: string;
  navigation?: ReactNode;
  onBackHold?: () => void;
  right?: ReactNode;
  big?: boolean;
  below?: ReactNode;
  status?: ReactNode;
  /** Temporarily replace the title row without remounting its live controls. */
  toolbar?: ReactNode;
};

export function TopBar({ title, subtitle, backTo, onBackHold, navigation, right, big, below, status, toolbar }: TopBarProps) {
  const showBack = !!backTo;
  const ref = useRef<HTMLElement>(null);
  // Anything that scrolls into view (the "New" divider, a highlighted
  // question) must clear the sticky header, whatever it contains.
  useEffect(() => {
    const el = ref.current;
    if (!el || el.closest("[inert]")) return;
    const apply = () => document.documentElement.style.setProperty("--topbar-h", `${el.offsetHeight}px`);
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <header ref={ref} className="topbar">
      <div hidden={!!toolbar} className={`topbar-inner ${big ? "topbar-big" : ""}`}>
        {backTo && <BackButton to={backTo} onHold={onBackHold} />}
        {navigation}
        <div className="topbar-title" style={{ paddingLeft: showBack ? 0 : 6 }}>
          <h1>{title}</h1>
          {subtitle && <div className="sub">{subtitle}</div>}
        </div>
        {right}
      </div>
      {toolbar && <div className="topbar-inner">{toolbar}</div>}
      {below}
      {status ?? <ConnectionStrip />}
    </header>
  );
}

/** Shown on every screen: the live connection is the product, so its loss is never silent. */
function ConnectionStrip() {
  const connection = useStore((s) => s.connection);
  const fromSnapshot = useStore((s) => s.fromSnapshot);
  const inboxLoaded = useStore(s => s.inboxLoaded);
  const problem = useStore(s => s.inboxProblem);
  const retrying = useStore(s => s.inboxRetrying);
  const user = useStore((s) => s.user);
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const inbox = window.location.pathname === "/";
  // A cold load has its own full-size recovery action. Once there are
  // rows, keep them visible and use one strip for both kinds of retry.
  if (!user || (inbox && !inboxLoaded && problem)) return null;
  if (inbox && problem === "unavailable") {
    return (
      <button type="button" className="status-strip" disabled={retrying} onClick={() => void loadInbox()}>
        {fromSnapshot ? "Showing saved inbox" : "Couldn’t refresh inbox"}
        <span><IconRefresh aria-hidden />{retrying ? "Retrying…" : "Retry"}</span>
      </button>
    );
  }
  if (connection !== "offline" && !(fromSnapshot && connection === "connecting")) return null;
  const savedInbox = fromSnapshot && inbox;
  return (
    <button type="button" className="status-strip" onClick={retryConnection}>
      {savedInbox ? "Showing saved inbox" : online ? "Reconnecting…" : "No connection"}
      <span><IconRefresh aria-hidden /> Retry</span>
    </button>
  );
}
