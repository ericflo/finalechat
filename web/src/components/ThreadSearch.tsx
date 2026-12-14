import { centerPassage, revealPassage } from "../lib/passage";
import { useSearchPattern } from "../lib/useSearchPattern";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ThreadMatches, snippet, type ThreadMatch } from "./ThreadMatches";
import { stripANSI } from "../lib/markdown";
import { navigate } from "../lib/router";
import { fullDateTime, shortTime } from "../lib/time";
import type { Message, Question } from "../lib/types";
import { IconClose, IconDown, IconList, IconSearch } from "./Icons";

export type ThreadItem = { kind: "message"; at: string; m: Message } | { kind: "question"; at: string; q: Question };

function questionEntry(q: Question): ThreadMatch {
  return {
    id: q.id,
    source: "Question",
    at: q.created_at,
    text: [
      q.prompt, ...(q.answer?.selected ?? []), q.answer?.text,
      ...(q.status === "pending" ? q.options.flatMap(o => [o.label, o.description]) : []),
    ].filter(Boolean).join("\n"),
  };
}

function entry(it: ThreadItem): ThreadMatch {
  if (it.kind === "question") return questionEntry(it.q);
  const { id, body, attachments, sender, origin, meta } = it.m;
  const source = sender === "system" ? "System" : sender === "user" ? (origin === "token" ? "Terminal" : "You")
    : meta.kind === "relay_report" ? "Report" : "Agent";
  return { id, source, at: it.at, text: [stripANSI(body), ...(attachments ?? []).map(a => a.filename)].join("\n") };
}

// Highlight in place without changing React's DOM, including sanitized
// Markdown. A card outline and the snippet also work without this API.
function reveal(id: string, question: boolean, pattern: RegExp) {
  const card = question ? document.getElementById(`q-prompt-${id}`)?.closest<HTMLElement>(".question") : document.getElementById(`message-${id}`);
  if (!card) return;
  card.dataset.findMatch = "";
  const clear = revealPassage(card, pattern, "thread-hit")?.clear;
  if (!clear) centerPassage(card.getBoundingClientRect());
  return () => {
    delete card.dataset.findMatch;
    clear?.();
  };
}

type Props = {
  thread: string;
  items: ThreadItem[];
  held: Question[];
  hasOlder: boolean;
  loading: boolean;
  onEarlier: () => Promise<void>;
  onMatch: (id: string | null) => void;
  onClose: () => void;
};

export function ThreadSearch({ thread, items, held, hasOlder, loading, onEarlier, onMatch, onClose }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [showList, setShowList] = useState(false);
  const [jump, setJump] = useState(0);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const previous = useRef<{ before: string; seen: Set<string> } | null>(null);
  // Count matching messages, not occurrences. Keep the selected id stable
  // while live messages arrive and when earlier pages are prepended.
  const entries = useMemo(() => [...held.map(questionEntry), ...items.map(entry)].reverse(), [items, held]);
  const term = query.trim();
  const canSearch = !!term && term.length <= 400 && Array.from(term).length <= 200;
  const searchHistory = () => navigate(`/search?thread=${encodeURIComponent(thread)}`, { searchQuery: term });
  const pattern = useSearchPattern(term);
  const matches = useMemo(() => pattern ? entries.filter(it => pattern.test(it.text)) : [], [entries, pattern]);
  const index = Math.max(0, matches.findIndex(it => it.id === selected));
  const current = matches[index];
  const id = current?.id;
  const question = current?.source === "Question";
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
    const frame = requestAnimationFrame(() => { clear = reveal(id, question, pattern); });
    return () => {
      cancelAnimationFrame(frame);
      clear?.();
    };
  }, [id, question, pattern, settled, onMatch, jump]);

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
      if (showList) return;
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
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && canSearch) {
                e.preventDefault();
                searchHistory();
                return;
              }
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
        {current ? (
          <button type="button" className="open-matches" aria-label="View matches" aria-description={count} title="View matches" aria-haspopup="dialog"
            onClick={event => {
              event.currentTarget.focus({ preventScroll: true });
              setShowList(true);
            }}>
            <IconList aria-hidden />
            <span role="status">{count}</span>
          </button>
        ) : <span role="status">{term ? count : scope}</span>}
        {current && pattern && (
          <div className="find-context">
            <span className="find-excerpt">{snippet(current.text, pattern)}</span>
            <time dateTime={current.at} title={fullDateTime(current.at)}>
              <span>{current.source} · </span>{shortTime(current.at)}
            </time>
          </div>
        )}
        {hasOlder && <button type="button" disabled={loading} title="Load the preceding page of messages and questions" onClick={() => {
          previous.current = { before: items[0]?.at ?? "", seen: new Set(entries.map(it => it.id)) };
          void onEarlier();
        }}>{loading ? "Loading…" : "Load earlier"}</button>}
        {canSearch && <button className="find-history" type="button" aria-label="Search full thread"
          title="Search this thread’s messages and filenames (Ctrl/⌘ + Enter)" aria-keyshortcuts="Control+Enter Meta+Enter"
          onClick={searchHistory}>Full thread</button>}
      </div>
      {showList && pattern && (
        <ThreadMatches matches={matches} current={index} pattern={pattern} recent={hasOlder}
          onClose={() => setShowList(false)}
          onSelect={key => {
            previous.current = null;
            setShowList(false);
            onMatch(null);
            setSelected(key);
            // Picking the current row should locate it again after scrolling.
            setJump(n => n + 1);
          }} />
      )}
    </div>
  );
}
