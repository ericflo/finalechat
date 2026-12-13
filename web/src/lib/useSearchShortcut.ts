import { useEffect, type RefObject } from "react";

const result = "[data-search-result]";
const modal = 'dialog[open], [role="dialog"]';
const movement = new Set(["ArrowDown", "ArrowUp", "Home", "End", "Escape"]);

// Use real focus so Enter, Space, Tab and opening a link in another tab
// stay native. Read the current order after any live insertions or removals.
function move(event: KeyboardEvent, field: HTMLInputElement) {
  const from = event.target;
  if (!(from instanceof HTMLElement)) return;
  if (from === field ? event.key !== "ArrowDown" : !from.matches(result)) return;
  const page = field.closest(modal) ?? field.closest(".page");
  if (!page?.contains(from)) return;
  const rows = Array.from(page.querySelectorAll<HTMLElement>(result));
  const at = rows.indexOf(from);
  const to = event.key === "Escape" ? field
    : event.key === "Home" ? rows[0]
    : event.key === "End" ? rows.at(-1)
    : event.key === "ArrowUp" ? rows[at - 1] ?? field
    : rows[at + 1];
  if (!to) return;
  event.preventDefault();
  to.focus({ preventScroll: true });
  (to.closest("label") ?? to).scrollIntoView({ block: "nearest" });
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
