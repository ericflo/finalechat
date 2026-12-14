import { useEffect, useRef, useState, type ReactNode } from "react";
import { BackButton, type BackSwitcher } from "./BackButton";
import { loadInbox, retryConnection, useStore } from "../lib/store";
import { IconRefresh } from "./Icons";

type TopBarProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  backTo?: string;
  navigation?: ReactNode;
  switcher?: BackSwitcher;
  right?: ReactNode;
  big?: boolean;
  below?: ReactNode;
  status?: ReactNode;
  /** Temporarily replace the title row without remounting its live controls. */
  toolbar?: ReactNode;
};

export function TopBar({ title, subtitle, backTo, switcher, navigation, right, big, below, status, toolbar }: TopBarProps) {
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
        {backTo && <BackButton to={backTo} switcher={switcher} />}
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
