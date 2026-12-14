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

export interface ImagePoint { x: number; y: number }

/** Use the image's position in the message as well as its name. Screenshots
 * can share a filename. Keep the pixel reference intact even for a long name. */
export function imageQuote(image: { filename: string; width?: number; height?: number }, index: number, point?: ImagePoint) {
  const chars = Array.from(quoteLine(image.filename));
  const name = chars.length > 60 ? chars.slice(0, 38).join("") + "…" + chars.slice(-21).join("") : chars.join("");
  const title = `Image ${index + 1} · ${name}`;
  return point ? `${title} · (${point.x}, ${point.y}) px from top left · ${image.width} × ${image.height}` : title;
}

// Match only against attachments on the linked message. Treat edited text,
// out-of-range coordinates and a changed attachment order as ordinary quotes.
export function quotedImage<T extends { kind: string; filename: string; width?: number; height?: number }>(
  quote: string, attachments: T[],
) {
  const prefix = /^Image ([1-8]) · /.exec(quote);
  if (!prefix) return;
  const index = Number(prefix[1]) - 1;
  const items = attachments.filter(a => a.kind === "image");
  const item = items[index];
  if (!item) return;
  const whole = imageQuote(item, index);
  if (quote === whole) return { items, index, item, point: undefined };
  if (!quote.startsWith(whole) || !item.width || !item.height) return;
  const match = /^ · \((\d+), (\d+)\)/.exec(quote.slice(whole.length));
  if (!match) return;
  const point = { x: Number(match[1]), y: Number(match[2]) };
  if (point.x >= item.width || point.y >= item.height || imageQuote(item, index, point) !== quote) return;
  return { items, index, item, point };
}
