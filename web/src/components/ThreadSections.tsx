import { useLayoutEffect, type KeyboardEvent, type RefObject } from "react";
import "./thread-sections.css";

type Props<K extends string> = {
  label: string;
  choices: [K, string, number][];
  current: K;
  onChange: (key: K) => void;
  list: RefObject<HTMLDivElement | null>;
};

// The index and the search results both lead to a position in the
// conversation. Left and Right choose a section, Down enters its list.
export function ThreadSections<K extends string>({ label, choices, current, onChange, list }: Props<K>) {
  return (
    <div className="index-sections" role="group" aria-label={label} onKeyDown={e => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const selected = list.current?.querySelector<HTMLButtonElement>("button[aria-current]");
        (selected ?? list.current?.querySelector("button"))?.focus();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const buttons = Array.from(e.currentTarget.querySelectorAll("button"));
        const at = buttons.indexOf(e.target as HTMLButtonElement);
        const next = buttons[(at + buttons.length + (e.key === "ArrowLeft" ? -1 : 1)) % buttons.length];
        next?.focus();
        next?.click();
      }
    }}>
      {choices.map(([key, title, n]) => n > 0 && (
        <button type="button" key={key} aria-pressed={key === current} onClick={e => {
          e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest" });
          onChange(key);
        }}>
          {title} <span>{n}</span>
        </button>
      ))}
    </div>
  );
}

// Center the reading position and line up a full row below the sticky
// date. Live updates and loading earlier history leave the scroll alone.
export function useSectionScroll(list: RefObject<HTMLDivElement | null>, page: string) {
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    const row = box.querySelector<HTMLButtonElement>("button[aria-current]");
    if (!row) {
      box.scrollTop = 0;
      return;
    }
    const dateHeight = box.firstElementChild?.matches("button") ? 0 : box.firstElementChild?.clientHeight ?? 0;
    const center = row.offsetTop - (box.clientHeight - row.clientHeight - dateHeight) / 2;
    let first: HTMLElement = row;
    while (first.previousElementSibling instanceof HTMLElement && first.previousElementSibling.offsetTop >= center) {
      first = first.previousElementSibling;
    }
    const start = (el: HTMLElement) => el.offsetTop - (el.tagName === "BUTTON" ? dateHeight : 0);
    // Near the end, the browser would clamp the requested scroll and
    // leave a partial line behind the sticky date. Back up to a whole
    // row when the current one will still fit.
    const limit = box.scrollHeight - box.clientHeight;
    while (start(first) > limit) {
      const previous = first.previousElementSibling;
      if (!(previous instanceof HTMLElement) || start(previous) + box.clientHeight < row.offsetTop + row.offsetHeight) break;
      first = previous;
    }
    box.scrollTop = start(first);
  }, [list, page]);
}

export function moveInSection(list: HTMLDivElement | null, event: KeyboardEvent) {
  if (!list || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (!["Home", "End", "ArrowUp", "ArrowDown"].includes(event.key)) return;
  const rows = Array.from(list.querySelectorAll("button"));
  const index = rows.indexOf(event.target as HTMLButtonElement);
  const target = event.key === "Home" ? rows[0] : event.key === "End" ? rows.at(-1)
    : rows[index + (event.key === "ArrowDown" ? 1 : -1)];
  if (!target) return;
  event.preventDefault();
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "nearest" });
}
