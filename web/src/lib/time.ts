import { useEffect, useState } from "react";

let clockOffset = 0;

/** Records the server's idea of "now" so expiries are judged on its clock, not the phone's. */
export function syncServerTime(iso: string | undefined) {
  if (!iso) return;
  const t = new Date(iso).getTime();
  if (Number.isFinite(t)) clockOffset = t - Date.now();
}

/** Milliseconds since the epoch on the server's clock. */
export function serverNow(): number {
  return Date.now() + clockOffset;
}

// The server omits trailing zeroes in fractional seconds. Plain string
// order puts .123Z after .123001Z, while Date alone loses microseconds.
export function compareTimestamps(a: string, b: string) {
  if (a === b) return 0;
  if (a.length === b.length && a.endsWith("Z") && b.endsWith("Z")) return a < b ? -1 : 1;
  const delta = Date.parse(a) - Date.parse(b);
  if (delta) return delta;
  const fraction = (iso: string) => Number("0." + (iso.match(/\.(\d+)/)?.[1] ?? "0"));
  return fraction(a) - fraction(b);
}

// ---------------------------------------------------------------------------
// One shared ticker per cadence. Relative times, countdowns and elapsed
// timers all read from it, so a screen full of rows costs one interval, and
// nothing ticks while the app is hidden.

interface Ticker {
  subs: Set<() => void>;
  timer: number | undefined;
  interval: number;
}

const tickers = new Map<number, Ticker>();

function startTicker(t: Ticker) {
  if (t.timer !== undefined || t.subs.size === 0) return;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  t.timer = window.setInterval(() => t.subs.forEach((fn) => fn()), t.interval);
}

function stopTicker(t: Ticker) {
  if (t.timer === undefined) return;
  window.clearInterval(t.timer);
  t.timer = undefined;
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    for (const t of tickers.values()) {
      if (document.visibilityState === "hidden") stopTicker(t);
      else {
        t.subs.forEach((fn) => fn());
        startTicker(t);
      }
    }
  });
}

/** The current server time, re-rendering every `intervalMs` while mounted and visible. */
export function useNow(intervalMs = 30000): number {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    let t = tickers.get(intervalMs);
    if (!t) {
      t = { subs: new Set(), timer: undefined, interval: intervalMs };
      tickers.set(intervalMs, t);
    }
    const ticker = t;
    const fn = () => setNow(serverNow());
    ticker.subs.add(fn);
    fn();
    startTicker(ticker);
    return () => {
      ticker.subs.delete(fn);
      if (ticker.subs.size === 0) stopTicker(ticker);
    };
  }, [intervalMs]);
  return now;
}

// ---------------------------------------------------------------------------

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

// Count local dates even when a clock change makes a day 23 or 25 hours.
function calendarDays(a: Date, b: Date) {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return (day(a) - day(b)) / 86400000;
}

/** Long form for places with room: "12 minutes ago", "yesterday". */
export function relativeTime(iso: string, now = serverNow()): string {
  const d = new Date(iso);
  const diff = d.getTime() - now;
  const abs = Math.abs(diff);
  if (abs < 45000) return "now";
  const minutes = Math.round(abs / 60000);
  if (minutes < 60) return rtf.format(Math.sign(diff) * minutes, "minute");
  const hours = Math.round(abs / 3600000);
  if (hours < 24) return rtf.format(Math.sign(diff) * hours, "hour");
  const today = new Date(now);
  const days = calendarDays(d, today);
  if (Math.abs(days) < 7) return rtf.format(days, "day");
  const sameYear = d.getFullYear() === today.getFullYear();
  return d.toLocaleDateString(undefined, sameYear ? { month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" });
}

/** Compact form for list rows: "now", "4m", "2h", "Tue", "Mar 3", "3/24/25". */
export function compactTime(iso: string, now = serverNow()): string {
  const d = new Date(iso);
  const diff = now - d.getTime();
  if (diff < 45000) return "now";
  const minutes = Math.round(diff / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(diff / 3600000);
  if (hours < 24) return `${hours}h`;
  const today = new Date(now);
  if (calendarDays(today, d) < 7) return d.toLocaleDateString(undefined, { weekday: "short" });
  const sameYear = d.getFullYear() === today.getFullYear();
  return d.toLocaleDateString(undefined, sameYear ? { month: "short", day: "numeric" } : { year: "2-digit", month: "numeric", day: "numeric" });
}

/** Time remaining as "12:30", "1h 05m" or "3d". Negative values read as "0:00". */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 3600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

export function shortTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function dayLabel(iso: string, now = new Date(serverNow())): string {
  const d = new Date(iso);
  const days = calendarDays(now, d);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days > 1 && days < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  if (d.getFullYear() !== now.getFullYear()) return d.toLocaleDateString(undefined, { weekday: "short", month: "long", day: "numeric", year: "numeric" });
  return d.toLocaleDateString(undefined, { weekday: "short", month: "long", day: "numeric" });
}

export function sameDay(a: string, b: string): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
}

export function fullDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
