const rows = (list: HTMLElement) => Array.from(list.querySelectorAll<HTMLElement>('.msg[id], [data-question-id]'));
const key = (row: HTMLElement) => row.id || `question-${row.dataset.questionId}`;
// A sheet pins the whole body with a negative top, taking the sticky
// header off screen. Its height still tells us where the text started.
const headerBottom = () => document.querySelector(".thread-page .topbar")?.getBoundingClientRect().height ?? 0;

// Save the first visible message relative to the sticky header. Earlier
// messages can reflow, and either the header or the reader's device can
// change size. Keep neighbors too in case the agent deletes that message.
export function capturePlace(list: HTMLElement) {
  const top = headerBottom();
  const all = rows(list);
  // Skip a clipped footer when the next message starts just below it.
  const i = all.findIndex(row => {
    const bounds = row.getBoundingClientRect();
    return bounds.bottom - top >= Math.min(bounds.height, 32);
  });
  if (i < 0) return null;
  return [all[i], all[i + 1], all[i - 1]].flatMap(row =>
    row ? [{ key: key(row), offset: row.getBoundingClientRect().top - top }] : []);
}

type Place = NonNullable<ReturnType<typeof capturePlace>>;

export function restorePlace(list: HTMLElement, place: Place, focus = false) {
  const current = new Map(rows(list).map(row => [key(row), row]));
  for (const anchor of place) {
    const row = current.get(anchor.key);
    if (!row) continue;
    if (focus) {
      row.tabIndex = -1;
      row.focus({ preventScroll: true });
    }
    // If a long message collapsed, keep the message itself on screen.
    const offset = anchor.offset < -row.offsetHeight ? 0 : anchor.offset;
    // Some engines truncate fractional scroll positions, causing even a
    // resize followed by its inverse to move the row down by one pixel.
    const top = Math.round(window.scrollY + row.getBoundingClientRect().top - headerBottom() - offset);
    window.scrollTo({ top, behavior: "instant" });
    // Chromium can apply one last frame of a smooth jump even after
    // a direct jump interrupts it inside the 80px near-bottom zone.
    if (focus) requestAnimationFrame(() => {
      const drift = window.scrollY - top;
      if (document.activeElement === row && drift >= 1 && drift < 80) window.scrollTo({ top, behavior: "instant" });
    });
    return true;
  }
  return false;
}

// History entries are independent even for the same thread. Keep only row
// identifiers and geometry in memory. No text or positions in browser state.
type ReadingPosition = { thread: string; place: Place; end?: string };
const positions = new Map<string, ReadingPosition>();

// Keep a bounded history of the most recent visit to each thread. Leaving
// at the live end supersedes any previous visit further up the transcript.
const maxPositions = 10;
type Visit = { thread: string; entry: string };
let visits: Visit[] = [];

export function previousThread(current: string) {
  return visits.find(visit => visit.thread !== current);
}

export function lastReadingEntry(thread: string) {
  const visit = visits.find(v => v.thread === thread);
  return visit && positions.has(visit.entry) ? visit.entry : undefined;
}

function storePosition(entry: string, position: ReadingPosition) {
  positions.set(entry, position);
  if (positions.size > maxPositions) positions.delete(positions.keys().next().value!);
}

export function resumeReading(entry: string, from: string) {
  const position = positions.get(from);
  if (position) storePosition(entry, position);
}

export function rememberReading(entry: string) {
  positions.delete(entry);
  const list = document.querySelector<HTMLElement>("[data-visited-thread]");
  const thread = list?.dataset.visitedThread;
  if (!list || !thread) return;
  visits = [{ thread, entry }, ...visits.filter(v => v.thread !== thread)].slice(0, maxPositions);
  if (!list.hasAttribute("data-reading-thread")) return;
  const place = capturePlace(list);
  if (!place) return;
  storePosition(entry, { thread, place, end: list.dataset.readingEnd });
}

export function readingPosition(entry: string, thread: string) {
  const position = positions.get(entry);
  return position?.thread === thread ? position : null;
}

export function forgetReadingPositions() {
  positions.clear();
  visits = [];
}
