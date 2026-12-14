import { readerPassages } from "./readerPassages";

// A soft wrap in a path splits the text into siblings around <wbr>.
// Match once and translate the offsets back to the original text nodes.
function matchRange(node: Node, pattern: RegExp) {
  const code = node.parentElement?.matches(".snippet-line > code") ? node.parentElement : null;
  if (code && node !== code.firstChild) return;
  const found = pattern.exec((code ?? node).textContent ?? "");
  if (!found) return;
  const range = document.createRange();
  const end = found.index + found[0].length;
  let offset = 0;
  for (let part: Node | null = node; part; part = part.nextSibling) {
    if (!(part instanceof Text)) continue;
    const next = offset + part.length;
    if (offset <= found.index && found.index < next) range.setStart(part, found.index - offset);
    if (end <= next) {
      range.setEnd(part, end - offset);
      return range;
    }
    offset = next;
  }
}

function findPassage(card: HTMLElement, pattern: RegExp, occurrence?: number) {
  // Only a selection from the reader needs all occurrences. Restrict
  // counting to the message so its author and other labels don't shift it.
  if (occurrence !== undefined) {
    const body = card.querySelector<HTMLElement>(".body, .screen-text");
    const selected = body && readerPassages(body, pattern).range(occurrence);
    if (selected) return selected;
  }
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest(".message-footer, .code-head, .table-head, .q-actions")) continue;
    const first = matchRange(node, pattern);
    if (first) return first;
  }
}

// Search within the rendered message so the match can sit inside a
// separately scrolling table, code block or terminal. Keep the linked
// passage and the live Find selection independent.
export function revealPassage(card: HTMLElement, pattern: RegExp, name: "thread-hit" | "linked-hit", occurrence?: number) {
  const range = findPassage(card, pattern, occurrence);
  if (!range || !range.getClientRects().length) return;
  if (typeof Highlight !== "undefined" && CSS.highlights) CSS.highlights.set(name, new Highlight(range));
  scrollToPassage(range);
  return { range, clear: () => { CSS.highlights?.delete(name); } };
}

export function scrollToPassage(range: Range, within?: HTMLElement) {
  const match = range.startContainer.parentElement;
  const scroller = match?.closest("pre, .screen-text, .table-scroll");
  if (scroller) {
    const rect = range.getBoundingClientRect();
    const bounds = scroller.getBoundingClientRect();
    // A table's sticky first column covers the left side of the viewport.
    const cell = match?.closest("td, th");
    const first = cell?.parentElement?.firstElementChild;
    if (first && first === cell) scroller.scrollLeft = 0;
    else {
      const inset = first?.getBoundingClientRect().width ?? 0;
      scroller.scrollLeft += rect.left - bounds.left - inset - (bounds.width - inset) / 3;
    }
    scroller.scrollTop += rect.top - bounds.top - bounds.height / 2;
  }
  const rect = range.getBoundingClientRect();
  if (within) {
    const bounds = within.getBoundingClientRect();
    within.scrollTop += rect.top + rect.height / 2 - (bounds.top + bounds.bottom) / 2;
  } else centerPassage(rect);
}

export function centerPassage(rect: DOMRect) {
  const top = document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0;
  const bottom = document.querySelector(".composer-wrap")?.getBoundingClientRect().top ?? window.innerHeight;
  window.scrollBy(0, rect.top + rect.height / 2 - (top + bottom) / 2);
}
