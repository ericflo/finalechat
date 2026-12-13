import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import "./lib/appearance";
import { ErrorBoundary, ToastHost } from "./components/Common";
import { parseInboxView } from "./lib/inbox";
import { isStandalone } from "./lib/push";
import { historyEntryKey, match, navigate, useRoute } from "./lib/router";
import { bootstrap, toast, useStore } from "./lib/store";
import { AuthScreen, AuthRedirect, authDestination } from "./screens/Auth";
import { DocsScreen } from "./screens/Docs";
import { HomeScreen } from "./screens/Home";
import { MessageSearchScreen } from "./screens/MessageSearch";
import { SavedScreen } from "./screens/Saved";
import { Board } from "./screens/Board";
import { Inbox } from "./screens/Inbox";
import { AgentsScreen } from "./screens/Agents";
import { SettingsScreen } from "./screens/Settings";
import { ThreadLayout } from "./components/ThreadSidebar";
import { ShortcutGuide } from "./components/ShortcutGuide";
import { ThreadScreen } from "./screens/Thread";
import { ArtifactScreen } from "./screens/Artifacts";
import { ResourceSettingsScreen } from "./screens/Connectors";
import { DraftSessionScreen } from "./screens/Draft";

function App() {
  const route = useRoute();
  const user = useStore((s) => s.user);
  const signup = useStore((s) => s.signup);

  useEffect(() => {
    void bootstrap();
  }, []);

  // Service worker messages: notification taps navigate inside the app.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (ev: MessageEvent) => {
      const data = ev.data as { type?: string; url?: string } | undefined;
      if (data?.type === "navigate" && data.url) navigate(data.url);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  const path = route.path;
  const isDocs = path === "/api/" || path === "/api";

  if (isDocs) return <DocsScreen path="/api/?format=md" title="API reference" />;
  if (path === "/agents" || path === "/agents/") return <DocsScreen path="/AGENTS.md" title="Agent guide" />;
  if (path === "/terms" || path === "/terms/") return <DocsScreen path="/terms.md" title="Terms of Service" />;
  if (path === "/privacy" || path === "/privacy/") return <DocsScreen path="/privacy.md" title="Privacy Policy" />;

  if (user === null) {
    return (
      <div className="centered">
        <span className="spinner" />
      </div>
    );
  }

  // The homepage has an address of its own, signed in or not.
  if (path === "/homepage" || path === "/homepage/") return <HomeScreen />;

  if (user === false) {
    // A visitor to a server that takes sign-ups lands on the homepage. A
    // private server (registration closed, or not yet claimed) and the
    // installed app go straight to the form.
    if (path === "/" && (signup === "open" || signup === "invite") && !isStandalone()) return <HomeScreen />;
    return <AuthScreen mode={path === "/register" ? "register" : "login"} destination={authDestination(route)} />;
  }

  // Protected links keep their original URL throughout sign-in. Only the
  // standalone forms need to move when the account becomes available.
  if (path === "/login" || path === "/register") return <AuthRedirect destination={authDestination(route)} />;

  return <ShortcutGuide route={route}><SignedIn route={route} /></ShortcutGuide>;
}

function SignedIn({ route }: { route: ReturnType<typeof useRoute> }) {
  const path = route.path;
  const artifact = match("/t/:thread/artifacts/:id", path);
  if (artifact) return <ErrorBoundary key={artifact.id}><ArtifactScreen id={artifact.id!} thread={artifact.thread!} selectedRevision={route.search.get("revision")} selectedViewer={route.search.get("viewer")} initialAnchor={route.search.get("anchor")} surface={route.search.get("surface")} /></ErrorBoundary>;
  const resource = match("/settings/resources/:id", path);
  if (resource) {
    const back = route.search.get("back");
    return <ErrorBoundary key={resource.id}><ResourceSettingsScreen id={resource.id!} backTo={back && back.startsWith("/") && !back.startsWith("//") ? back : undefined} /></ErrorBoundary>;
  }
  const draft = match("/new/:resource", path);
  if (draft || path === "/new" || path === "/new/") return <ErrorBoundary key="draft"><DraftSessionScreen resourceId={draft?.resource ?? null} /></ErrorBoundary>;
  if (path === "/board") return <Board />;
  if (path === "/search") return <MessageSearchScreen key={historyEntryKey()} />;
  if (path === "/saved") return <SavedScreen key={historyEntryKey()} thread={route.search.get("thread")} />;
  const thread = match("/t/:id", path);
  if (thread) {
    const from = route.search.get("from");
    return (
      <ThreadLayout current={thread.id!}>
        {showList => (
          <ErrorBoundary key={thread.id}>
            <ThreadScreen id={thread.id!} showList={showList} settingsOpen={route.search.get("panel") === "settings"}
              backTo={from === "board" ? "/board" : from === "saved" ? "/saved" : from === "search" ? "/search" : "/"}
              highlightQuestion={route.search.get("q")} highlightMessage={route.search.get("m")} />
          </ErrorBoundary>
        )}
      </ThreadLayout>
    );
  }
  if (path === "/settings") return <SettingsScreen search={route.search} />;
  if (path === "/settings/agents") return <AgentsScreen fromInbox={route.search.get("from") === "inbox"} />;
  return <Inbox filter={route.search.get("filter")} view={parseInboxView(route.search.get("view"))} />;
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((reg) => {
        reg.addEventListener("updatefound", () => {
          const sw = reg.installing;
          if (!sw) return;
          sw.addEventListener("statechange", () => {
            if (sw.state === "installed" && navigator.serviceWorker.controller) {
              toast("A new version of Finalechat is ready.", "info", { label: "Reload", onClick: () => window.location.reload() });
            }
          });
        });
      })
      .catch(() => {
        // Service worker is an enhancement; the app works without it.
      });
  });
  // A rolling deploy can serve a fresh index with assets the old replica no
  // longer has; one reload picks the matching pair up.
  window.addEventListener(
    "error",
    (ev) => {
      const target = ev.target as HTMLElement | null;
      if (!target || !(target instanceof HTMLScriptElement || target instanceof HTMLLinkElement)) return;
      try {
        if (sessionStorage.getItem("fc.reloaded") === "1") return;
        sessionStorage.setItem("fc.reloaded", "1");
      } catch {
        return;
      }
      window.location.reload();
    },
    true,
  );
}

registerServiceWorker();

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
    <ToastHost />
  </StrictMode>,
);
