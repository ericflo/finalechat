import { useEffect, useRef, useState, type ReactNode } from "react";
import { goBack } from "../lib/router";
import { retryConnection, useStore } from "../lib/store";
import { IconBack, IconRefresh } from "./Icons";

function BackButton({ to, onHold }: { to: string; onHold?: () => void }) {
  const destination = to.startsWith("/settings") ? "Settings" : to.startsWith("/saved") ? "Saved messages"
    : to === "/search" ? "Message search" : to.startsWith("/t/") ? "Thread" : "Inbox";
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
      onKeyDown={e => {
        held.current = false;
        if (!onHold || !e.altKey || e.key !== "ArrowDown") return;
        e.preventDefault();
        open();
      }}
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

export function TopBar({ title, subtitle, backTo, onBackHold, right, big, below }: { title: ReactNode; subtitle?: ReactNode; backTo?: string; onBackHold?: () => void; right?: ReactNode; big?: boolean; below?: ReactNode }) {
  const showBack = !!backTo;
  const ref = useRef<HTMLElement>(null);
  // Anything that scrolls into view (the "New" divider, a highlighted
  // question) must clear the sticky header, whatever it contains.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => document.documentElement.style.setProperty("--topbar-h", `${el.offsetHeight}px`);
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <header ref={ref} className="topbar">
      <div className={`topbar-inner ${big ? "topbar-big" : ""}`}>
        {backTo && <BackButton to={backTo} onHold={onBackHold} />}
        <div className="topbar-title" style={{ paddingLeft: showBack ? 0 : 6 }}>
          <h1>{title}</h1>
          {subtitle && <div className="sub">{subtitle}</div>}
        </div>
        {right}
      </div>
      {below}
      <ConnectionStrip />
    </header>
  );
}

/** Shown on every screen: the live connection is the product, so its loss is never silent. */
function ConnectionStrip() {
  const connection = useStore((s) => s.connection);
  const fromSnapshot = useStore((s) => s.fromSnapshot);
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
  if (!user || (connection !== "offline" && !(fromSnapshot && connection === "connecting"))) return null;
  const savedInbox = fromSnapshot && window.location.pathname === "/";
  return (
    <button type="button" className="status-strip" onClick={retryConnection}>
      {savedInbox ? "Showing saved inbox" : online ? "Reconnecting…" : "No connection"}
      <span><IconRefresh aria-hidden /> Retry</span>
    </button>
  );
}
