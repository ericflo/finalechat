import { useEffect, type RefObject } from "react";

const result = "[data-search-result]";
const modal = 'dialog[open], [role="dialog"]';
const movement = new Set(["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", "Escape"]);

// Follow the rendered columns, including incomplete rows on either side
// of a date heading. Only measure the current row and the one next to it.
function adjacentRow(items: HTMLElement[], at: number, step: 1 | -1) {
  const origin = items[at]!.getBoundingClientRect();
  let row: number | undefined;
  let nearest: HTMLElement | undefined;
  let distance = Infinity;
  for (let i = at + step; i >= 0 && i < items.length; i += step) {
    const item = items[i]!;
    const { top, left } = item.getBoundingClientRect();
    if (top === origin.top) continue;
    row ??= top;
    if (top !== row) break;
    const gap = Math.abs(left - origin.left);
    if (gap < distance) {
      nearest = item;
      distance = gap;
      if (gap < 1) break;
    }
  }
  return nearest;
}

// Use real focus so Enter, Space, Tab and opening a link in another tab
// stay native. Read the current order after any live insertions or removals.
function move(event: KeyboardEvent, field: HTMLInputElement) {
  const from = event.target;
  if (!(from instanceof HTMLElement)) return;
  if (from === field ? event.key !== "ArrowDown" : !from.matches(result)) return;
  const grid = from.closest("[data-search-grid]");
  if (!grid && (event.key === "ArrowLeft" || event.key === "ArrowRight")) return;
  const page = field.closest(modal) ?? field.closest(".page");
  if (!page?.contains(from)) return;
  const rows = Array.from(page.querySelectorAll<HTMLElement>(result));
  const at = rows.indexOf(from);
  let to: HTMLElement | undefined;
  switch (event.key) {
    case "Escape": to = field; break;
    case "Home": to = rows[0]; break;
    case "End": to = rows.at(-1); break;
    case "ArrowLeft": to = rows[at - 1]; break;
    case "ArrowRight": to = rows[at + 1]; break;
    case "ArrowUp": to = (grid ? adjacentRow(rows, at, -1) : rows[at - 1]) ?? field; break;
    case "ArrowDown": to = grid ? adjacentRow(rows, at, 1) : rows[at + 1]; break;
  }
  if (grid || to) event.preventDefault();
  if (!to) return;
  to.focus({ preventScroll: true });
  (to.closest("label, [data-search-grid] article") ?? to).scrollIntoView({ block: "nearest" });
}

/** A dialog can have its own search field, but neither a search behind
 * it nor a nested image viewer should lose focus to a background field. */
export function useSearchShortcut(input: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey || event.shiftKey) return;
      const command = event.ctrlKey || event.metaKey;
      if (command ? event.key.toLowerCase() !== "k" : !movement.has(event.key)) return;
      const field = input.current;
      if (!field || field.disabled || field.closest("[inert]")) return;
      const owner = field.closest(modal);
      if (owner ? document.activeElement?.closest(modal) !== owner : document.querySelector(modal)) return;
      if (command) {
        event.preventDefault();
        field.focus();
        field.select();
      } else {
        move(event, field);
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [input]);
}
