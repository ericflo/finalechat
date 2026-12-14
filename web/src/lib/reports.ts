// A relayed agent's report too long for one post arrives as several posts,
// each with meta `part` (from 1) and `parts`, and a closing line
// "_(part i of n)_" so the text says it on clients that do not read meta.
// Pure functions, tested in web/tests/reports.mjs.

import { Lexer, type Token } from "marked";

export type ReportPart = { part: number; parts: number };

/** Whether the agent wrote this while it was still working (meta
 * `mid_turn`), not as the last word of a turn: there is no turn to count
 * the time and tool calls of yet. */
export function reportMidTurn(meta: Record<string, unknown> | null | undefined): boolean {
  return meta?.mid_turn === true;
}

/** Which part of a longer report a message is, or null for a whole one. */
/** "45s", "4m", "1h 5m". */
export function reportDuration(meta: Record<string, unknown>) {
  const ms = meta.duration_ms;
  if (typeof ms !== "number" || ms <= 0 || reportMidTurn(meta)) return;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 60)}h`;
}

export function reportPart(meta: Record<string, unknown> | null | undefined): ReportPart | null {
  const part = meta?.part;
  const parts = meta?.parts;
  if (typeof part !== "number" || typeof parts !== "number") return null;
  if (!Number.isInteger(part) || !Number.isInteger(parts) || parts < 2 || part < 1 || part > parts) return null;
  return { part, parts };
}

/** The report's own text: the body without a closing marker line for this
 * part's numbers, which the card already shows. Anything else is kept. */
export function reportText(body: string, p: ReportPart | null): string {
  if (!p) return body;
  const trimmed = body.replace(/\s+$/, "");
  const cut = trimmed.lastIndexOf("\n");
  const last = trimmed.slice(cut + 1).trim();
  if (cut < 0 || last !== `_(part ${p.part} of ${p.parts})_`) return body;
  return trimmed.slice(0, cut).replace(/\s+$/, "");
}

// A single short paragraph can be read and quoted in place. Keep block
// content and embedded resources behind the normal expansion control.
export function isBriefReport(text: string) {
  if (!text || text.length > 120 || /[\r\n<]|!\[/.test(text.trimEnd())) return false;
  return Lexer.lex(text)[0]?.type === "paragraph";
}

// Fold Markdown links down to their labels. Use the same parser as the
// expanded report so parentheses in URLs and literal examples in code
// don't eat the words that follow. This stays plain text, never HTML.
function labels(tokens: Token[]): string {
  return tokens.map(token => {
    if (token.type === "link" || token.type === "image") return token.text || token.href;
    if ((token.type === "em" || token.type === "strong") && token.tokens) return labels(token.tokens);
    return token.raw;
  }).join("");
}

function plain(line: string) {
  return line.replace(/[*`]+/g, "").replace(/^(_{1,3})(.+)\1$/, "$2").replace(/\s+/g, " ").trim();
}

// Prefer what the agent wrote about a code sample to a stray line from
// inside it. Keep the first line separate for Reply, regardless of how
// much of the preview happens to fit on screen.
export function reportPreview(body: string) {
  const lines: string[] = [];
  let lead = "";
  let fence = "";
  let code = "";
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (fence) {
      if (line.startsWith(fence) && /^(`+|~+)$/.test(line)) fence = "";
      else if (!code) code = line;
      continue;
    }
    const delimiter = /^(`{3,}|~{3,})/.exec(line);
    if (delimiter) {
      fence = delimiter[1]!;
      continue;
    }
    // The first option in a list or a quoted instruction by itself
    // could be mistaken for the conclusion of the preceding paragraph.
    if (lines.length && /^(?:[-*+]\s+|\d+[.)]\s+|[>|]|#{1,6}\s+)/.test(line)) break;
    const prose = line.replace(/^(?:#{1,6}\s+|[-*+]\s+|>\s*|\d+[.)]\s+)/, "");
    // Avoid parsing unbounded single-line logs just to draw a preview.
    const text = plain(prose.length <= 4096 && prose.includes("](") ? labels(Lexer.lexInline(prose)) : prose);
    if (text) {
      if (!lines.length) lead = plain(prose);
      lines.push(text);
    }
    if (lines.length >= 2 || text.length >= 240) break;
  }
  return { lead: lead || code, preview: lines.join(" ") || code };
}
