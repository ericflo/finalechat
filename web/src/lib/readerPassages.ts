// Read the sanitized message, skipping buttons inserted by the code and
// table readers. A match can cross inline formatting or a soft path break.
export function readerPassages(root: HTMLElement, needle: string | RegExp) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const parts: { node: Text; start: number; end: number }[] = [];
  let body = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof HTMLBRElement) body += "\n";
    if (!(node instanceof Text) || !node.length || node.parentElement?.closest(".code-head, .table-head, button:not(.linked-quote button)")) continue;
    const start = body.length;
    body += node.data;
    parts.push({ node, start, end: body.length });
  }

  // Quotes collapse whitespace. Match search text the same way, mapping
  // both ends back to offsets in the original code or prose in one pass.
  const normalized = body.replace(/\s+/g, " ");
  const spaces = /\s{2,}/g;
  let space = spaces.exec(body);
  let extra = 0;
  const originalOffset = (offset: number) => {
    while (space && space.index < offset + extra) {
      extra += space[0].length - 1;
      space = spaces.exec(body);
    }
    return offset + extra;
  };
  const hits: { start: number; end: number }[] = [];
  const add = (at: number, length: number) => {
    hits.push({ start: originalOffset(at), end: originalOffset(at + length) });
  };
  if (typeof needle === "string") {
    const quote = (needle.endsWith("…") ? needle.slice(0, -1) : needle).replace(/\s+/g, " ").trim();
    const at = normalized.indexOf(quote);
    if (quote && at >= 0) add(at, quote.length);
  } else {
    const all = new RegExp(needle.source, "giu");
    for (const match of normalized.matchAll(all)) add(match.index, match[0].length);
  }

  function* segments(index: number) {
    const hit = hits[index];
    if (!hit) return;
    for (const { node, start, end } of parts) {
      if (start >= hit.end) break;
      if (end <= hit.start) continue;
      yield { node, from: Math.max(0, hit.start - start), to: Math.min(node.length, hit.end - start) };
    }
  }

  // The live conversation uses the same offsets without replacing any
  // text nodes under selection, links or code controls.
  const range = (index: number) => {
    let result: Range | undefined;
    for (const { node, from, to } of segments(index)) {
      if (!result) {
        result = document.createRange();
        result.setStart(node, from);
      }
      result.setEnd(node, to);
    }
    return result;
  };

  // Only the active occurrence needs DOM nodes. Restore the exact text
  // nodes when moving on, even when two hits share a single paragraph.
  const mark = (index: number) => {
    const undo: (() => void)[] = [];
    let first: HTMLElement | undefined;
    for (const { node, from, to } of segments(index)) {
      const prefix = document.createTextNode(node.data.slice(0, from));
      const middle = document.createElement("mark");
      middle.className = "quoted-passage";
      middle.textContent = node.data.slice(from, to);
      const suffix = document.createTextNode(node.data.slice(to));
      node.replaceWith(prefix, middle, suffix);
      first ??= middle;
      undo.push(() => { prefix.replaceWith(node); middle.remove(); suffix.remove(); });
    }
    if (first) return { first, clear: () => { for (const restore of undo) restore(); } };
  };
  return { count: hits.length, mark, range };
}
