import { useSearchPattern } from "../lib/useSearchPattern";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { stripANSI } from "../lib/markdown";
import type { Message, Question } from "../lib/types";
import { IconClose, IconDown, IconSearch } from "./Icons";

export type ThreadItem = { kind: "message"; at: string; m: Message } | { kind: "question"; at: string; q: Question };

type Entry = { id: string; text: string; question: boolean; at: string };

function questionEntry(q: Question): Entry {
  return {
    id: q.id,
    question: true,
    at: q.created_at,
    text: [
      q.prompt, ...(q.answer?.selected ?? []), q.answer?.text,
      ...(q.status === "pending" ? q.options.flatMap(o => [o.label, o.description]) : []),
    ].filter(Boolean).join("\n"),
  };
}

function entry(it: ThreadItem): Entry {
  if (it.kind === "question") return questionEntry(it.q);
  const { id, body, attachments } = it.m;
  return { id, question: false, at: it.at, text: [stripANSI(body), ...(attachments ?? []).map(a => a.filename)].join("\n") };
}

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

// Highlight in place without changing React's DOM, including sanitized
// Markdown. A card outline and the snippet also work without this API.
function reveal(id: string, question: boolean, pattern: RegExp) {
  const card = question ? document.getElementById(`q-prompt-${id}`)?.closest<HTMLElement>(".question") : document.getElementById(`message-${id}`);
  if (!card) return;
  card.dataset.findMatch = "";
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  let range: Range | undefined;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest(".message-footer, .code-head, .table-head, .q-actions")) continue;
    range = matchRange(node, pattern);
    if (range) break;
  }
  if (range && typeof Highlight !== "undefined" && CSS.highlights) CSS.highlights.set("thread-hit", new Highlight(range));
  if (range) {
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
  }
  const rect = range?.getBoundingClientRect() ?? card.getBoundingClientRect();
  const top = document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0;
  const bottom = document.querySelector(".composer-wrap")?.getBoundingClientRect().top ?? window.innerHeight;
  window.scrollBy(0, rect.top + rect.height / 2 - (top + bottom) / 2);
  return () => {
    delete card.dataset.findMatch;
    CSS.highlights?.delete("thread-hit");
  };
}

function snippet(text: string, pattern: RegExp) {
  const match = pattern.exec(text);
  if (!match) return null;
  const start = Math.max(0, match.index - 12);
  const clean = (part: string) => part.replace(/\*\*|~~|`+|^#{1,6} /gm, "").replace(/\s+/g, " ");
  const end = match.index + match[0].length;
  return <>{start > 0 && "…"}{clean(text.slice(start, match.index))}<mark>{match[0]}</mark>{clean(text.slice(end, end + 72))}</>;
}

type Props = {
  items: ThreadItem[];
  held: Question[];
  hasOlder: boolean;
  loading: boolean;
  onEarlier: () => Promise<void>;
  onMatch: (id: string | null) => void;
  onClose: () => void;
};

export function ThreadSearch({ items, held, hasOlder, loading, onEarlier, onMatch, onClose }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const previous = useRef<{ before: string; seen: Set<string> } | null>(null);
  // Count matching messages, not occurrences. Keep the selected id stable
  // while live messages arrive and when earlier pages are prepended.
  const entries = useMemo(() => [...held.map(questionEntry), ...items.map(entry)].reverse(), [items, held]);
  const term = query.trim();
  const pattern = useSearchPattern(term);
  const matches = useMemo(() => pattern ? entries.filter(it => pattern.test(it.text)) : [], [entries, pattern]);
  const index = Math.max(0, matches.findIndex(it => it.id === selected));
  const current = matches[index];
  const id = current?.id;
  const question = current?.question;
  useLayoutEffect(() => {
    if (previous.current && !loading) {
      const { before, seen } = previous.current;
      const earlier = matches.find(it => it.at <= before && !seen.has(it.id));
      previous.current = null;
      if (earlier) {
        setSelected(earlier.id);
        return;
      }
    }
    if (id && selected !== id) setSelected(id);
  }, [matches, id, selected, loading]);

  // Debounce typing only. The arrows should advance immediately.
  const [settled, setSettled] = useState<RegExp | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(pattern), 100);
    return () => window.clearTimeout(timer);
  }, [pattern]);

  useLayoutEffect(() => {
    if (!id || !pattern || pattern !== settled) {
      onMatch(null);
      return;
    }
    // Commit the target synchronously before the next frame so a folded
    // report or long message has opened by the time we measure its text.
    onMatch(id);
    let clear: (() => void) | undefined;
    const frame = requestAnimationFrame(() => { clear = reveal(id, !!question, pattern); });
    return () => {
      cancelAnimationFrame(frame);
      clear?.();
    };
  }, [id, question, pattern, settled, onMatch]);

  const change = (text: string) => {
    previous.current = null;
    setQuery(text);
    setSelected(null);
  };
  const move = (step: number) => {
    if (!matches.length) return;
    previous.current = null;
    setSelected(matches[(index + step + matches.length) % matches.length]!.id);
  };

  const scope = hasOlder ? "Recent messages" : "Entire thread";
  const count = current ? `${index + 1} of ${matches.length}` : hasOlder ? "No matches loaded" : "No matches";
  return (
    <div className="thread-find" role="search" aria-label="Find in thread" onKeyDown={e => {
      if (e.key === "Escape" && !e.nativeEvent.isComposing) {
        e.preventDefault();
        onClose();
      }
    }}>
      <div className="find-row">
        <div className="search">
          <IconSearch aria-hidden="true" />
          <input
            ref={input}
            autoFocus
            type="search"
            placeholder="Find in thread"
            aria-label="Find in thread"
            autoComplete="off"
            enterKeyHint="search"
            value={query}
            onChange={e => change(e.target.value)}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
              if (e.key === "Enter" || e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                move(e.key === "ArrowDown" || e.shiftKey ? -1 : 1);
              }
            }}
          />
          {query && <button type="button" aria-label="Clear search" onClick={() => { change(""); input.current?.focus(); }}><IconClose /></button>}
        </div>
        <button type="button" className="icon-btn" title="Older match (Enter)" aria-label="Older match" disabled={matches.length < 2} onClick={() => move(1)}><IconDown className="find-older" /></button>
        <button type="button" className="icon-btn" title="Newer match (Shift+Enter)" aria-label="Newer match" disabled={matches.length < 2} onClick={() => move(-1)}><IconDown /></button>
      </div>
      <div className="find-info">
        <span role="status">{term ? count : scope}</span>
        {current && pattern && <span className="find-excerpt">{snippet(current.text, pattern)}</span>}
        {hasOlder && <button type="button" disabled={loading} onClick={() => {
          previous.current = { before: items[0]?.at ?? "", seen: new Set(entries.map(it => it.id)) };
          void onEarlier();
        }}>{loading ? "Loading…" : "Search earlier"}</button>}
      </div>
    </div>
  );
}
