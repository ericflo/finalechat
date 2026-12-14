import { useEffect, useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { forgetListPreview, rememberListPreview } from "./listPreview";
import { rememberReading, resumeReading } from "./threadPlace";
import { rememberPassage, rememberSearch } from "./searchMemory";

export interface Route {
  path: string;
  search: URLSearchParams;
}

const listeners = new Set<() => void>();

function current(): Route {
  return { path: window.location.pathname, search: new URLSearchParams(window.location.search) };
}

/* History works like an app's navigation stack. Each entry this app pushes
   carries a key (its scroll position is remembered under it) and the trail
   of entries before it, so Back can pop to the screen you came from, at the
   place you left it, instead of pushing a fresh copy of that screen. */

interface NavState {
  key: string;
  trail: string[];
}

const maxTrail = 50;

/** Where a screen was left: its offset, and the first visible element that
 * marks itself with data-scroll-anchor (an inbox row) and how far down the
 * screen it sat. Coming back puts that element where it was, so a card
 * that loads late above the list, or rows that moved, do not shift what
 * you were looking at. */
interface Spot {
  y: number;
  anchor?: string;
  offset?: number;
  focusResult?: boolean;
}
const positions = new Map<string, Spot>();

function navState(): NavState | null {
  const s = window.history.state as Partial<NavState> | null;
  return s && typeof s.key === "string" && Array.isArray(s.trail) ? (s as NavState) : null;
}

function newKey(): string {
  return Math.random().toString(36).slice(2, 10);
}

const pathOf = (to: string) => new URL(to, window.location.href).pathname;
const here = () => window.location.pathname + window.location.search;
// A thread places itself: at the "New" divider, a linked message, or the end.
const placesItself = (path: string) => /^\/t\/[^/]+$/.test(path);

if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
if (!navState()) window.history.replaceState({ key: newKey(), trail: [] } satisfies NavState, "");
let currentKey = (navState() as NavState).key;

/** Stable across a trip to a thread and Back, distinct for a fresh inbox. */
export function historyEntryKey(): string {
  return currentKey;
}

/** The page's scroll position, also while a sheet pins the body. */
function scrollPosition(): number {
  const body = document.body.style;
  return body.position === "fixed" ? Math.max(0, -parseFloat(body.top || "0") || 0) : window.scrollY;
}

/** `leaving` is where the reader is going: that thread's own row is not an
 * anchor, since new activity there is what moves it up the list. */
function remember(leaving?: string) {
  rememberReading(currentKey);
  const spot: Spot = { y: scrollPosition() };
  const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--topbar-h")) || 0;
  // A sheet pins the list while the reader pages through messages. Its
  // current link may be several screens away from the one that opened it.
  const selected = location.pathname === "/saved" || location.pathname === "/search"
    ? document.querySelector("a[data-search-result][aria-current=true]") : null;
  // Inbox keyboard navigation also returns to the link that opened the thread.
  const focused = document.activeElement;
  const result = focused?.matches("a[data-search-result]:focus-visible") && focused.getAttribute("href") === leaving
    ? focused : selected;
  if (result && result.getAttribute("href") === leaving) {
    const row = result.closest<HTMLElement>("[data-scroll-anchor]");
    if (row?.dataset.scrollAnchor) {
      const rect = row.getBoundingClientRect();
      const offset = result.hasAttribute("aria-current") && (rect.top < header || rect.bottom > window.innerHeight)
        ? Math.max(header + 8, (header + window.innerHeight - rect.height) / 2)
        : rect.top;
      positions.set(currentKey, { ...spot, anchor: row.dataset.scrollAnchor, offset, focusResult: true });
      return;
    }
  }
  const skip = leaving ? pathOf(leaving) : null;
  for (const el of document.querySelectorAll<HTMLElement>("[data-scroll-anchor]")) {
    const r = el.getBoundingClientRect();
    if (r.bottom <= header + 1) continue;
    if (r.top >= window.innerHeight) break;
    const key = el.dataset.scrollAnchor as string;
    if (pathOf(key) === skip) continue;
    spot.anchor = key;
    spot.offset = r.top;
    break;
  }
  positions.set(currentKey, spot);
}

// Restoring holds the spot for a moment while late content settles (a card
// loading above the list, which Safari does not compensate for), but never
// fights the reader: any touch, wheel or key ends it.
let cancelRestore: (() => void) | null = null;

function restore(spot: Spot) {
  cancelRestore?.();
  let focus = spot.focusResult;
  const target = () => {
    if (spot.anchor !== undefined) {
      const el = document.querySelector<HTMLElement>(`[data-scroll-anchor="${CSS.escape(spot.anchor)}"]`);
      if (el && focus) {
        focus = false;
        const link = el.matches("a") ? el : el.querySelector<HTMLElement>("a[data-search-result]");
        if (document.activeElement === document.body) link?.focus({ preventScroll: true });
      }
      if (el) return window.scrollY + el.getBoundingClientRect().top - (spot.offset ?? 0);
    }
    return spot.y;
  };
  const apply = () => {
    const y = Math.max(0, Math.round(target()));
    if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
  };
  apply();
  const until = performance.now() + 1000;
  // A paginated screen may still be fetching the rows it had when the
  // reader left. Wait for that render before the final positioning pass.
  const pending = document.querySelector("[data-scroll-pending]");
  let raf = 0;
  const events = ["touchstart", "wheel", "keydown", "pointerdown"] as const;
  const stop = () => {
    cancelAnimationFrame(raf);
    events.forEach((e) => window.removeEventListener(e, stop, true));
    cancelRestore = null;
  };
  const tick = () => {
    if (pending?.isConnected && pending.hasAttribute("data-scroll-pending") && performance.now() < until + 9000) {
      raf = requestAnimationFrame(tick);
      return;
    }
    apply();
    if (performance.now() > until) stop();
    else raf = requestAnimationFrame(tick);
  };
  events.forEach((e) => window.addEventListener(e, stop, { capture: true, passive: true }));
  cancelRestore = stop;
  raf = requestAnimationFrame(tick);
}

export type LinkOptions = { resumeFrom?: string; passage?: string; occurrence?: number };
type NavigationOptions = LinkOptions & { replace?: boolean; transition?: boolean; alreadyAnimated?: boolean; searchQuery?: string };

export function navigate(to: string, opts: NavigationOptions = {}) {
  cancelRestore?.();
  if (!opts.replace) remember(to);
  if (!placesItself(pathOf(to))) forgetListPreview();
  else if (!placesItself(location.pathname)) rememberListPreview(location.pathname, scrollPosition());
  const trail = navState()?.trail ?? [];
  const moved = pathOf(to) !== window.location.pathname;
  const next: NavState = opts.replace ? { key: newKey(), trail } : { key: newKey(), trail: [...trail, here()].slice(-maxTrail) };
  if (opts.replace) window.history.replaceState(next, "", to);
  else window.history.pushState(next, "", to);
  currentKey = next.key;
  if (opts.resumeFrom) resumeReading(currentKey, opts.resumeFrom);
  if (opts.passage) rememberPassage(currentKey, opts.passage, opts.occurrence);
  if (opts.searchQuery) rememberSearch(currentKey, opts.searchQuery, 0);
  if (opts.transition === false) {
    listeners.forEach((l) => l());
    return;
  }
  // A new screen starts at the top; a change within one (a filter, a
  // panel) leaves the reader where they are.
  const top = () => {
    if (!moved || placesItself(window.location.pathname)) return;
    // A link can target a section on the newly mounted screen. Do this
    // after the swap so resetting the scroll position doesn't undo the jump.
    const section = window.location.hash && document.getElementById(window.location.hash.slice(1));
    if (section) {
      section.focus({ preventScroll: true });
      section.scrollIntoView();
    } else {
      window.scrollTo(0, 0);
    }
  };
  notify(() => {
    if (moved) window.scrollTo(0, 0);
  }, top, opts.alreadyAnimated);
}

// Set while Back pops several entries: if the trail was stale and the pop
// lands somewhere else, go to the intended screen instead.
let backTarget: { to: string; alreadyAnimated: boolean } | null = null;

/** The header's Back: pop to the nearest earlier entry on `to`'s screen
 * (where you came from, scrolled where you left it), or replace this entry
 * with `to` when there is none (a thread opened from a notification). */
export function goBack(to: string, { alreadyAnimated = false } = {}) {
  const trail = navState()?.trail ?? [];
  const want = pathOf(to);
  for (let i = trail.length - 1; i >= 0; i--) {
    if (pathOf(trail[i] as string) === want) {
      backTarget = { to, alreadyAnimated };
      window.history.go(i - trail.length);
      return;
    }
  }
  navigate(to, { replace: true, alreadyAnimated });
}

window.addEventListener("popstate", () => {
  cancelRestore?.();
  // The location is already the destination; the page is still the one left.
  remember(window.location.href);
  const target = backTarget;
  backTarget = null;
  if (target && pathOf(target.to) !== window.location.pathname) {
    navigate(target.to, { replace: true, alreadyAnimated: target.alreadyAnimated });
    return;
  }
  let s = navState();
  if (!s) {
    s = { key: newKey(), trail: [] };
    window.history.replaceState(s, "");
  }
  currentKey = s.key;
  const spot = positions.get(s.key) ?? { y: 0 };
  notify(undefined, () => {
    if (!placesItself(window.location.pathname)) {
      forgetListPreview();
      restore(spot);
    }
  }, target?.alreadyAnimated);
});

/** Swaps screens inside a view transition where the browser has them, so a
 * tap on a thread does not replace the whole viewport in one frame. The
 * scroll hooks run on either side of the swap, inside the transition, so
 * neither the old nor the new screen is seen at the wrong position. */
function notify(before?: () => void, after?: () => void, alreadyAnimated = false) {
  const swap = () => {
    before?.();
    flushSync(() => listeners.forEach((l) => l()));
    after?.();
  };
  type Transition = { ready: Promise<void>; finished: Promise<void>; updateCallbackDone: Promise<void> };
  const doc = document as Document & { startViewTransition?: (fn: () => void) => Transition };
  // The thread layout stays mounted across conversations, including
  // history Back/Forward. A root snapshot can blank both panes after a
  // large scroll change and intercept a quick second touch on the toolbar.
  const withinThreads = placesItself(location.pathname) && document.querySelector(".thread-layout");
  if (!withinThreads && !alreadyAnimated && typeof doc.startViewTransition === "function" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    // A second navigation skips the first transition; that rejection is
    // routine, not an error.
    const t = doc.startViewTransition(swap);
    const quiet = () => {};
    t.ready.catch(quiet);
    t.finished.catch(quiet);
    t.updateCallbackDone.catch(quiet);
  } else {
    // Out of the caller's stack: a navigation can start during a render
    // (the post-login redirect), where React cannot flush synchronously.
    queueMicrotask(swap);
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState(current);
  useEffect(() => {
    const update = () => setRoute(current());
    listeners.add(update);
    return () => {
      listeners.delete(update);
    };
  }, []);
  return route;
}

export function onLinkClick(e: MouseEvent<HTMLAnchorElement>, options: LinkOptions = {}) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const href = e.currentTarget.getAttribute("href");
  if (!href || e.currentTarget.target === "_blank") return;
  // A native hash navigation can scroll before popstate, losing the old
  // position. Save it through the router before jumping to the section.
  if (href.startsWith("#")) {
    const section = document.getElementById(href.slice(1));
    if (!section) return;
    e.preventDefault();
    if (window.location.hash !== href) navigate(href, { transition: false });
    section.focus({ preventScroll: true });
    section.scrollIntoView();
    return;
  }
  if (!href.startsWith("/")) return;
  e.preventDefault();
  // Picking the same hit again returns to the passage after scrolling.
  // A different phrase can also lead to this exact message.
  navigate(href, { ...options, replace: !!options.passage && href === here() });
}

/** Matches `/t/:id` style patterns. */
export function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split("/").filter(Boolean);
  const s = path.split("/").filter(Boolean);
  if (p.length !== s.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    const seg = p[i] as string;
    const val = s[i] as string;
    if (seg.startsWith(":")) {
      try {
        params[seg.slice(1)] = decodeURIComponent(val);
      } catch {
        params[seg.slice(1)] = val;
      }
    }
    else if (seg !== val) return null;
  }
  return params;
}
