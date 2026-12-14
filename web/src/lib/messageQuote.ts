/** Keep a selection inside its own message. A copy preserves whitespace
 * and line breaks, while a reply turns the passage into a short quote. */
export function selectedPassage(button: HTMLElement) {
  const body = button.closest(".msg")?.querySelector(".body") ?? button.closest(".reader-slot")?.querySelector(".original-content .md");
  const selection = window.getSelection();
  if (!body || !selection || !body.contains(selection.anchorNode) || !body.contains(selection.focusNode)) return "";
  const text = selection.toString();
  return text.trim() ? text : "";
}

export function messageQuote(button: HTMLElement, fallback: string, selected = selectedPassage(button)) {
  const body = button.closest(".msg")?.querySelector<HTMLElement>(".body");
  // Keep the block toolbar out of a quote.
  const first = body?.firstElementChild;
  const rendered = first?.matches(".code-block, .table-block") ? first.querySelector<HTMLElement>("pre, table")?.innerText : body?.innerText;
  return quoteLine(selected || rendered?.trim().split("\n", 1)[0] || fallback);
}

// Limit the text kept with a folded preview, including a single line of
// log output that might be as large as the whole report.
export function quoteLine(source: string) {
  const limit = 120;
  // Each code point needs at most two UTF-16 units. One extra unit is
  // enough to tell whether to reserve the last spot for the ellipsis.
  const chars = Array.from(source.replace(/\s+/g, " ").trim().slice(0, 2 * limit + 1));
  return chars.length > limit ? chars.slice(0, limit - 1).join("").trimEnd() + "…" : chars.join("");
}
