import type { KeyboardEvent } from "react";

// Read the current DOM order so older pages, linked messages and newly
// arrived messages are immediately reachable. Leave editing, questions,
// code blocks, galleries and their own key handlers alone.
const rows = (list: HTMLElement) => Array.from(list.querySelectorAll<HTMLElement>(".msg[id]:has(.message-actions)"));
const tools = ".message-actions button.message-action, .report-toggle, .message-fold";
const kinds = [".message-more", ".bookmark", ".labeled", ".message-reuse", ".message-copy", ".message-link", ".mark-unread", ".message-inspect", ".report-toggle", ".message-fold"];
const viewport = () => ({
  top: document.querySelector(".thread-page .topbar")?.getBoundingClientRect().bottom ?? 0,
  bottom: document.querySelector(".thread-page .composer-wrap")?.getBoundingClientRect().top ?? innerHeight,
});

function actions(row: HTMLElement) {
  const buttons = Array.from(row.querySelectorAll<HTMLButtonElement>(tools))
    .filter(button => !button.disabled && button.getClientRects().length);
  // In Transcript the menu precedes the content visually, including
  // the expand control on a report.
  const menu = buttons.findIndex(button => button.matches(".message-more"));
  if (menu > 0 && row.closest(".transcript")) buttons.unshift(...buttons.splice(menu, 1));
  return buttons;
}

function primary(buttons: HTMLButtonElement[]) {
  return buttons.find(button => button.matches(".message-more, .bookmark")) ?? buttons[0];
}

/** Start at the last visible toolbar, even when reading older messages.
 * A single long message may fill the screen with its toolbar below it. */
export function focusVisibleMessage(list: HTMLElement) {
  const { top, bottom } = viewport();
  let fallback: HTMLButtonElement | undefined;
  for (const row of rows(list).reverse()) {
    const bounds = row.getBoundingClientRect();
    if (bounds.bottom <= top) break;
    if (bounds.top >= bottom) continue;
    const button = primary(actions(row));
    if (!button) continue;
    const rect = button.getBoundingClientRect();
    if (rect.top >= top && rect.bottom <= bottom) {
      button.focus({ preventScroll: true });
      return true;
    }
    fallback ??= button;
  }
  fallback?.focus();
  return !!fallback;
}

export function moveMessageAction(e: KeyboardEvent<HTMLDivElement>) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.nativeEvent.isComposing) return;
  const button = e.target;
  if (!(button instanceof HTMLButtonElement) || !button.matches(tools)) return;
  const row = button.closest<HTMLElement>(".msg[id]");
  if (!row || !e.currentTarget.contains(row)) return;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    e.preventDefault();
    const options = actions(row);
    const next = options.indexOf(button) + (e.key === "ArrowLeft" ? -1 : 1);
    options[next]?.focus();
    return;
  }
  if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
  e.preventDefault();
  const all = rows(e.currentTarget);
  const dest = e.key === "Home" ? all[0] : e.key === "End" ? all.at(-1)
    : all[all.indexOf(row) + (e.key === "ArrowUp" ? -1 : 1)];
  if (!dest || dest === row) return;
  const kind = kinds.find(selector => button.matches(selector));
  const options = actions(dest);
  const next = (kind && options.find(option => option.matches(kind))) || primary(options);
  if (!next) return;
  next.focus({ preventScroll: true });
  const { top, bottom } = viewport();
  // Keep the whole message in sight if it fits between the sticky bars.
  const target = dest.offsetHeight + 24 <= bottom - top ? dest : next;
  target.scrollIntoView({ block: "nearest", behavior: "instant" });
}
