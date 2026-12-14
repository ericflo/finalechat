/// <reference lib="webworker" />
// Finalechat service worker: push notifications, badge, notification taps,
// an app-shell cache so the installed app opens instantly, and a bounded
// cache of attachment images so a thread reads offline.

declare const __APP_VERSION__: string;
const sw = self as unknown as ServiceWorkerGlobalScope;

interface NotificationAction {
  action: string;
  title: string;
  icon?: string;
}

const VERSION = __APP_VERSION__;
const SHELL_CACHE = `fc-shell-${VERSION}`;
const ASSET_CACHE = `fc-assets-${VERSION}`;
const MEDIA_CACHE = "fc-media-v1";
const MEDIA_LIMIT = 160;
// Only images, and only ones a phone can hold many of; a 10 MiB PDF is
// fetched again rather than evicting sixty screenshots.
const MEDIA_MAX_BYTES = 4 * 1024 * 1024;

interface PushPayload {
  type: "message" | "question" | "test";
  title: string;
  body: string;
  url: string;
  tag: string;
  thread_id?: string;
  message_id?: string;
  question_id?: string;
  options?: string[];
  important?: boolean;
  badge?: number;
}

// Only return the app shell for routes the client can actually render.
const appRoute = /^\/(?:t\/[^/]+(?:\/artifacts\/[^/]+)?|new(?:\/[^/]+)?|settings(?:\/agents|\/resources\/[^/]+)?|saved|board|search|login|register|agents|homepage|privacy|terms)?\/?$/;

const versionTag = `name="finalechat-version" content="${encodeURIComponent(VERSION)}"`;

function shellAssets(html: string) {
  const paths = new Set<string>();
  for (const [, path] of html.matchAll(/(?:src|href)=["'](\/assets\/[\w.-]+\.(?:js|css))["']/g)) {
    if (path) paths.add(path);
  }
  const files = [...paths];
  if (!files.some(path => path.endsWith(".js")) || !files.some(path => path.endsWith(".css"))) {
    throw new Error("Incomplete application shell");
  }
  return files;
}

// On the first visit the worker doesn't control the page yet. Cache the
// assets referenced by this exact HTML (including Vite module preloads)
// before replacing the previous working installation. The server may be
// rolling between two releases, so another fetch of / could name other files.
async function installShell() {
  const index = await fetch("/", { cache: "no-cache" });
  if (!index.ok) throw new Error("Application shell unavailable");
  const html = await index.clone().text();
  if (!html.includes(versionTag)) throw new Error("Worker and application releases differ");
  const files = shellAssets(html);
  const assets = await caches.open(ASSET_CACHE);
  await assets.addAll([
    "/manifest.webmanifest", "/icons/icon-192.png", "/icons/badge-96.png", "/icons/favicon.svg", "/icons/apple-touch-icon.png",
    ...files.map(path => new Request(path, { cache: "force-cache" })),
  ]);
  // Publish the offline document last. Even a rejected installation
  // must not leave a mismatched document for a later attempt.
  const shell = await caches.open(SHELL_CACHE);
  await shell.put("/", index);
  await sw.skipWaiting();
}

sw.addEventListener("install", event => event.waitUntil(installShell()));

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => (k.startsWith("fc-shell-") && k !== SHELL_CACHE) || (k.startsWith("fc-assets-") && k !== ASSET_CACHE)).map((k) => caches.delete(k)));
      await trimMedia();
      await sw.clients.claim();
      // Each open tab can compare the installed build to its own document.
      for (const client of await sw.clients.matchAll({ type: "window" })) {
        client.postMessage({ type: "installed", version: VERSION });
      }
    })(),
  );
});

// A new index can reach the browser while another replica still returns
// 404 for its scripts. Stage just the missing assets before handing that
// HTML to the browser. Never overwrite the installed offline document.
async function navigation(req: Request) {
  const page = await fetch(req).catch(() => null);
  if (page && page.status < 500) {
    if (page.status !== 200 || !page.headers.get("Content-Type")?.includes("text/html")) return page;
    try {
      const html = await page.clone().text();
      if (html.includes(versionTag) || !html.includes('name="finalechat-version"')) return page;
      const assets = await caches.open(ASSET_CACHE);
      const files = shellAssets(html);
      const present = await Promise.all(files.map(path => assets.match(path)));
      const missing = files.filter((_, i) => !present[i]);
      // Cache.addAll commits the batch only when every fetch succeeds.
      if (missing.length) await assets.addAll(missing.map(path => new Request(path, { cache: "no-cache" })));
      return page;
    } catch {
      // Try the known working release below, keeping the requested URL.
    }
  }
  const installed = await caches.open(SHELL_CACHE).then(cache => cache.match("/")).catch(() => null);
  return installed ?? page ?? Response.error();
}

sw.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== sw.location.origin) return;

  // Attachment bytes are immutable and worth keeping for offline reading.
  if (url.pathname.startsWith("/api/v1/attachments/")) {
    event.respondWith(
      caches.open(MEDIA_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        const type = res.headers.get("content-type") ?? "";
        const size = Number(res.headers.get("content-length") ?? "0");
        if (res.ok && res.status === 200 && type.startsWith("image/") && size <= MEDIA_MAX_BYTES) {
          // A full quota fails the put; trim anyway so the next one fits.
          void cache
            .put(req, res.clone())
            .catch(() => {})
            .finally(trimMedia);
        }
        return res;
      }),
    );
    return;
  }
  // Everything else under the API, and the agent-facing documents, is live.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/cli/") || url.pathname.startsWith("/skill/")) return;
  if (["/AGENTS.md", "/agents.md", "/llms.txt", "/install.sh", "/openapi.json", "/healthz", "/readyz", "/version"].includes(url.pathname)) return;

  // Assets: use the installed copy first. Retry once so a rolling deploy's
  // brief mismatch does not white-screen the app.
  if (url.pathname === "/manifest.webmanifest" || url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        let res = await fetch(req).catch(() => null);
        if (!res || !res.ok) {
          await new Promise((r) => setTimeout(r, 800));
          res = await fetch(req).catch(() => null);
        }
        if (!res) return Response.error();
        if (res.ok) void cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  if (req.mode === "navigate" && appRoute.test(url.pathname)) {
    event.respondWith(navigation(req));
  }
});

async function trimMedia() {
  try {
    const cache = await caches.open(MEDIA_CACHE);
    const keys = await cache.keys();
    if (keys.length <= MEDIA_LIMIT) return;
    // Cache keys come back in insertion order; drop the oldest.
    await Promise.all(keys.slice(0, keys.length - MEDIA_LIMIT).map((k) => cache.delete(k)));
  } catch {
    // ignore
  }
}

sw.addEventListener("push", (event) => {
  let payload: PushPayload | null = null;
  try {
    payload = event.data ? (event.data.json() as PushPayload) : null;
  } catch {
    payload = null;
  }
  if (!payload) {
    payload = { type: "message", title: "Finalechat", body: event.data?.text() ?? "New activity", url: "/", tag: "generic" };
  }
  event.waitUntil(showNotification(payload));
});

async function showNotification(p: PushPayload) {
  const clients = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
  // The thread is open on screen right now: no buzz for what the user is
  // already reading. Web Push requires a visible notification per push
  // (Chrome shows a generic one otherwise), so post it silent with no
  // vibration and clear it right away. The in-app view refreshes (via the
  // postMessage below) so nothing is missed; the badge still updates.
  if (isViewingThread(clients, p)) {
    const quiet: NotificationOptions & { renotify?: boolean; timestamp?: number } = {
      tag: p.tag,
      body: " ",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      data: p,
      silent: true,
      renotify: false,
      requireInteraction: false,
      timestamp: Date.now(),
    };
    await sw.registration.showNotification(p.title, quiet);
    if (typeof p.badge === "number") await setBadge(p.badge);
    for (const c of clients) c.postMessage({ type: "refresh", payload: p });
    setTimeout(async () => {
      const shown = await sw.registration.getNotifications({ tag: p.tag });
      shown.forEach((n) => n.close());
    }, 1000);
    return;
  }

  const actions: NotificationAction[] = [];
  if (p.type === "question" && p.options && p.options.length > 0 && p.options.length <= 3) {
    for (const label of p.options.slice(0, 2)) actions.push({ action: `answer:${label}`, title: label });
  }
  if (p.type === "message" && p.thread_id) actions.push({ action: "open", title: "Open" });

  const options: NotificationOptions & { renotify?: boolean; vibrate?: number[]; actions?: NotificationAction[]; timestamp?: number } = {
    body: p.body,
    tag: p.tag,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    data: p,
    renotify: true,
    requireInteraction: p.type === "question",
    actions,
    timestamp: Date.now(),
  };
  if (p.type === "question" || p.important) options.vibrate = [80, 40, 80];

  const title = p.type === "question" ? `❓ ${p.title}` : p.important ? `❗ ${p.title}` : p.title;
  await sw.registration.showNotification(title, options);
  if (typeof p.badge === "number") await setBadge(p.badge);
  for (const c of clients) c.postMessage({ type: "refresh", payload: p });
}

// isViewingThread reports whether a visible or focused window client is
// already on the pushed thread (path /t/<id>, exact or a sub-route such as
// an artifact view). The thread id comes from the payload's thread_id field,
// falling back to the notification URL's path so older payloads still match.
function isViewingThread(clients: readonly WindowClient[], p: PushPayload): boolean {
  const threadId = p.thread_id || threadIdFromUrl(p.url);
  if (!threadId) return false;
  const prefix = `/t/${threadId}`;
  return clients.some((c) => {
    if (c.visibilityState !== "visible" && !c.focused) return false;
    let path: string;
    try {
      path = new URL(c.url).pathname.replace(/\/+$/, "") || "/";
    } catch {
      return false;
    }
    return path === prefix || path.startsWith(prefix + "/");
  });
}

function threadIdFromUrl(url: string | undefined): string {
  if (!url) return "";
  try {
    const path = new URL(url, sw.location.origin).pathname;
    const m = /^\/t\/([^/]+)/.exec(path);
    return m?.[1] ?? "";
  } catch {
    return "";
  }
}

async function setBadge(n: number) {
  const nav = sw.navigator as WorkerNavigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try {
    if (n > 0) await nav.setAppBadge?.(n);
    else await nav.clearAppBadge?.();
  } catch {
    // unsupported
  }
}

sw.addEventListener("notificationclick", (event) => {
  const p = event.notification.data as PushPayload | undefined;
  event.notification.close();
  const action = event.action;
  event.waitUntil(
    (async () => {
      if (action.startsWith("answer:") && p?.question_id) {
        const label = action.slice("answer:".length);
        try {
          // The browser supplies Sec-Fetch-Site itself; the cookie rides along.
          const res = await fetch(`/api/v1/questions/${p.question_id}/answer`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ selected: [label] }),
          });
          if (res.ok) {
            await sw.registration.showNotification("Answered", { body: `${label} · ${p.title}`, tag: p.tag, icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", silent: true });
            const clients = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
            for (const c of clients) c.postMessage({ type: "refresh" });
            return;
          }
        } catch {
          // fall through to opening the app
        }
      }
      await focusOrOpen(p?.url ?? "/");
    })(),
  );
});

async function focusOrOpen(url: string) {
  const target = new URL(url, sw.location.origin);
  const clients = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const c of clients) {
    if (new URL(c.url).origin === sw.location.origin) {
      await c.focus();
      c.postMessage({ type: "navigate", url: target.pathname + target.search });
      return;
    }
  }
  await sw.clients.openWindow(target.href);
}

sw.addEventListener("pushsubscriptionchange", (event) => {
  const e = event as ExtendableEvent & { oldSubscription?: PushSubscription | null; newSubscription?: PushSubscription | null };
  e.waitUntil(
    (async () => {
      const applicationServerKey = e.oldSubscription?.options.applicationServerKey ?? undefined;
      const sub = e.newSubscription ?? (await sw.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey }));
      await fetch("/api/v1/push/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(sub.toJSON()),
      });
    })(),
  );
});

sw.addEventListener("message", (event) => {
  const data = event.data as { type?: string } | undefined;
  if (data?.type === "skip-waiting") void sw.skipWaiting();
  if (data?.type === "clear-media") void caches.delete(MEDIA_CACHE);
});
