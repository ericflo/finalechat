/** Quote the selected passage only when both ends are inside this message.
 * Otherwise use the rendered lead line, keeping identifiers and filenames intact. */
export function messageQuote(button: HTMLElement, fallback: string) {
  const body = button.closest(".msg")?.querySelector<HTMLElement>(".body");
  const selection = window.getSelection();
  const selected = body && selection && body.contains(selection.anchorNode) && body.contains(selection.focusNode)
    ? selection.toString().trim()
    : "";
  // Keep the block toolbar out of a quote.
  const first = body?.firstElementChild;
  const rendered = first?.matches(".code-block, .table-block") ? first.querySelector<HTMLElement>("pre, table")?.innerText : body?.innerText;
  const source = selected || rendered?.trim().split("\n", 1)[0] || fallback;
  const chars = Array.from(source.replace(/\s+/g, " ").trim());
  return chars.length > 120 ? chars.slice(0, 119).join("").trimEnd() + "…" : chars.join("");
}
