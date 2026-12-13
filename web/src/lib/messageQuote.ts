/** Keep a selection inside its own message. A copy preserves whitespace
 * and line breaks, while a reply turns the passage into a short quote. */
export function selectedPassage(button: HTMLElement) {
  const body = button.closest(".msg")?.querySelector(".body");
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
  const source = selected || rendered?.trim().split("\n", 1)[0] || fallback;
  const chars = Array.from(source.replace(/\s+/g, " ").trim());
  return chars.length > 120 ? chars.slice(0, 119).join("").trimEnd() + "…" : chars.join("");
}
