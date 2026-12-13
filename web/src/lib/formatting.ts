export type Format = "bold" | "italic" | "heading" | "bullet" | "quote" | "code" | "block";

interface FormatEdit { from: number; to: number; insert: string; start: number; end: number }

// Offsets use the same UTF-16 units as textarea.selectionStart. Keep the
// selected text active so a second press can remove the formatting.
export function formatMarkdown(text: string, start: number, end: number, format: Format): FormatEdit {
  const edit = (from: number, to: number, insert: string, left = 0, right = 0) => ({
    from, to, insert, start: from + left, end: from + insert.length - right,
  });
  if (format === "heading" || format === "bullet" || format === "quote") {
    const from = text.slice(0, start).lastIndexOf("\n") + 1;
    const limit = end > start && text[end - 1] === "\n" ? end - 1 : end;
    const newline = text.indexOf("\n", limit);
    const to = newline < 0 ? text.length : newline;
    const lines = text.slice(from, to).split("\n");
    const prefix = { heading: "## ", bullet: "- ", quote: "> " }[format];
    const remove = lines.every(line => !line || line.startsWith(prefix)) && lines.some(Boolean);
    const result = lines.map(line => {
      if (!line && lines.length > 1) return line;
      if (remove) return line.slice(prefix.length);
      return line.startsWith(prefix) ? line : prefix + line;
    }).join("\n");
    if (start === end) {
      const offset = Math.max(0, start - from + result.length - (to - from));
      return edit(from, to, result, offset, result.length - offset);
    }
    return edit(from, to, result);
  }

  // With no selection, toggle a whole fenced block or the current line.
  // Keep the insertion point on the same character after changing the fence.
  if (format === "block" && start === end) {
    let fence: { from: number; inner: number; size: number } | undefined;
    // Scan once, even if a long draft contains many unmatched backticks.
    for (const match of text.matchAll(/^ {0,3}(`{3,})(.*)$/gm)) {
      const at = match.index;
      const size = match[1]!.length;
      const tail = match[2]!;
      if (!fence) {
        if (at > start) break;
        if (!tail.includes("`")) fence = { from: at, inner: at + match[0].length + 1, size };
      } else if (size >= fence.size && !tail.trim()) {
        const to = at + match[0].length;
        if (start <= to) {
          const body = text.slice(fence.inner, at - 1);
          const offset = Math.max(0, Math.min(body.length, start - fence.inner));
          return edit(fence.from, to, body, offset, body.length - offset);
        }
        fence = undefined;
      }
    }
    const from = text.slice(0, start).lastIndexOf("\n") + 1;
    const next = text.indexOf("\n", end);
    const to = next < 0 ? text.length : next;
    if (from < to) {
      const change = formatMarkdown(text, from, to, format);
      const caret = change.start + start - from;
      return { ...change, start: caret, end: caret };
    }
  }

  let selected = text.slice(start, end);
  const code = format === "code" || format === "block";
  const block = code && (format === "block" || selected.includes("\n"));
  if (!code && selected.trim()) {
    start += selected.length - selected.trimStart().length;
    end -= selected.length - selected.trimEnd().length;
    selected = text.slice(start, end);
  }

  let marker = format === "bold" ? "**" : "_";
  if (code) {
    // A pasted Markdown example may contain its own backticks.
    const longest = (selected.match(/`+/g) ?? []).reduce((n, run) => Math.max(n, run.length), 0);
    marker = "`".repeat(Math.max(block ? 3 : 1, longest + 1));
  }
  const pad = block ? "\n" : code && (selected.startsWith("`") || selected.endsWith("`")) ? " " : "";
  const open = marker + pad;
  const close = pad + marker;
  const before = text.slice(0, start);
  const after = text.slice(end);
  if (before.endsWith(open) && after.startsWith(close)) {
    return edit(start - open.length, end + close.length, selected);
  }
  if (!code && selected.length >= marker.length * 2 && selected.startsWith(marker) && selected.endsWith(marker)) {
    return edit(start, end, selected.slice(marker.length, -marker.length));
  }
  const left = (block && before && !before.endsWith("\n") ? "\n" : "") + open;
  const right = close + (block && after && !after.startsWith("\n") ? "\n" : "");
  return edit(start, end, left + selected + right, left.length, right.length);
}
