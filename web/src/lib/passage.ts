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

type FileMatch = { node: HTMLElement; caption: string };

// Images have no visible filename and a portrait may show it twice.
// Count the controls in display order, once per file, after the body.
export function matchingFiles(root: HTMLElement, pattern: RegExp) {
  const files: FileMatch[] = [];
  for (const node of root.querySelectorAll<HTMLElement>(".att-image, .att-file")) {
    const filename = node.matches(".att-image") ? node.title : node.querySelector(".att-name")?.textContent;
    if (!filename) continue;
    const match = pattern.exec(filename);
    if (!match) continue;
    const before = Array.from(filename.slice(0, match.index));
    const caption = before.length < 18 ? filename : "…" + before.slice(-10).join("") + filename.slice(match.index);
    files.push({ node, caption });
  }
  return files;
}

export function revealFile(file: FileMatch, name: "reader-hit" | "thread-hit" | "linked-hit", within?: HTMLElement) {
  const attribute = "data-" + name;
  const row = file.node.closest(".att-grid:not(.portrait) .att-row");
  const label = attribute + "-label";
  file.node.setAttribute(attribute, "");
  row?.setAttribute(label, file.caption);
  const range = document.createRange();
  range.selectNode(file.node);
  scrollToPassage(range, within);
  return { range, clear: () => {
    file.node.removeAttribute(attribute);
    row?.removeAttribute(label);
  } };
}

function findPassage(card: HTMLElement, pattern: RegExp, occurrence?: number) {
  // Only a selection from the reader needs all occurrences. Restrict
  // counting to the message so its author and other labels don't shift it.
  if (occurrence !== undefined) {
    const body = card.querySelector<HTMLElement>(".body, .screen-text");
    const passages = body && readerPassages(body, pattern);
    const selected = passages?.range(occurrence) ?? matchingFiles(card, pattern)[occurrence - (passages?.count ?? 0)];
    if (selected) return selected;
  }
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest(".message-footer, .code-head, .table-head, .q-actions, .att-grid, .att-file")) continue;
    const first = matchRange(node, pattern);
    if (first) return first;
  }
  return matchingFiles(card, pattern)[0];
}

// Search within the rendered message so the match can sit inside a
// separately scrolling table, code block or terminal. Keep the linked
// passage and the live Find selection independent.
export function revealPassage(card: HTMLElement, pattern: RegExp, name: "thread-hit" | "linked-hit", occurrence?: number) {
  const range = findPassage(card, pattern, occurrence);
  if (!range) return;
  if ("node" in range) return revealFile(range, name);
  if (!range.getClientRects().length) return;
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
