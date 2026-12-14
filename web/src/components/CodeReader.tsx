import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchPattern } from "../lib/useSearchPattern";
import { CopyButton, Sheet } from "./Common";
import { IconClose, IconDown, IconMinus, IconPlus, IconSearch, IconTerminal } from "./Icons";
import "./code-reader.css";

type Snippet = { language: string; text: string };
type Hits = { offsets: number[]; length: number; current: number };

// Number original lines with pseudo-elements so numbers stay out of
// selections. Even a one-letter search in a large log has bounded DOM cost.
const Lines = memo(function Lines({ text, count, numbered, offsets, length, current }: { text: string; count: number; numbered: boolean } & Hits) {
  let hit = Math.max(0, current - 100);
  const limit = Math.min(offsets.length, hit + 201);
  function content(start: number, end: number) {
    if (hit >= limit || offsets[hit]! >= end) return text.slice(start, end);
    const parts: ReactNode[] = [];
    while (hit < limit && offsets[hit]! < end) {
      const pos = offsets[hit]!;
      parts.push(text.slice(start, pos), <mark key={pos} aria-current={hit === current || undefined}>{text.slice(pos, pos + length)}</mark>);
      start = pos + length;
      hit++;
    }
    parts.push(text.slice(start, end));
    return parts;
  }
  if (!numbered || count > 2000) return <code>{content(0, text.length)}</code>;
  let start = 0;
  return <code className="numbered">{Array.from({ length: count }, (_, index) => {
    const end = index === count - 1 ? text.length : text.indexOf("\n", start) + 1;
    const line = <span key={index} data-line={index + 1}>{content(start, end)}</span>;
    start = end;
    return line;
  })}</code>;
});

export function countLines(text: string) {
  let n = text.endsWith("\n") || !text ? 0 : 1;
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") n++;
  return n;
}

// Move just the reader, including when an unwrapped line extends off screen.
function reveal(pre: HTMLElement) {
  const rect = pre.querySelector('mark[aria-current]')?.getClientRects()[0];
  if (!rect) return;
  const bounds = pre.getBoundingClientRect();
  if (rect.top < bounds.top + 8 || rect.bottom > bounds.top + pre.clientHeight - 8)
    pre.scrollTop += rect.top - bounds.top - pre.clientHeight / 2;
  if (rect.left < bounds.left + 8 || rect.right > bounds.left + pre.clientWidth - 8)
    pre.scrollLeft += rect.left - bounds.left - Math.max(8, (pre.clientWidth - rect.width) / 2);
}

export function ReaderText({ text, count, label, terminal = false }: { text: string; count: number; label: string; terminal?: boolean }) {
  const defaultSize = terminal ? 13 : 15;
  const [size, setSize] = useState(defaultSize);
  const [wrap, setWrap] = useState(true);
  const [query, setQuery] = useState<string | null>(null);
  const [current, setCurrent] = useState(0);
  const pre = useRef<HTMLPreElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  // Keep the prompt in view when changing wrap or zoom, unless the
  // reader has scrolled back through earlier output.
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    const el = pre.current;
    if (terminal && el && atEnd.current && !query) el.scrollTop = el.scrollHeight;
  }, [terminal, wrap, size, query]);
  const open = query !== null;
  const pattern = useSearchPattern(query ?? "");
  const offsets = useMemo(() => {
    const positions: number[] = [];
    if (pattern) {
      const search = new RegExp(pattern, "giu");
      let found;
      while ((found = search.exec(text))) positions.push(found.index);
    }
    return positions;
  }, [pattern, text]);

  function close() {
    setQuery(null);
    setCurrent(0);
    toggle.current?.focus({ preventScroll: true });
  }
  function step(delta: number) {
    if (offsets.length) setCurrent(n => (n + delta + offsets.length) % offsets.length);
  }
  useLayoutEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    const viewer = pre.current!.closest(".code-reader")!;
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (document.activeElement !== document.body && !viewer.contains(document.activeElement)) return;
      if (event.key === "Escape" && open) {
        event.preventDefault();
        event.stopPropagation();
        close();
      } else if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        if (!open) setQuery("");
        else { input.current?.focus(); input.current?.select(); }
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open]);
  useLayoutEffect(() => {
    if (!offsets.length) return;
    const el = pre.current!;
    reveal(el);
    const observer = new ResizeObserver(() => reveal(el));
    observer.observe(el);
    return () => observer.disconnect();
  }, [offsets, current, wrap, size]);

  return (
    <>
      {open && <div className="reader-find" role="search">
        <input ref={input} type="text" inputMode="search" enterKeyHint="next" autoCapitalize="off" autoComplete="off" spellCheck={false}
          aria-label="Find text" placeholder="Find text" maxLength={512} value={query}
          onChange={e => { setQuery(e.target.value); setCurrent(0); }}
          onKeyDown={e => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing || e.keyCode === 229) return;
            e.preventDefault();
            e.stopPropagation();
            step(e.shiftKey ? -1 : 1);
          }} />
        <span role="status">{query && (offsets.length ? `${current + 1} / ${offsets.length}` : "No matches")}</span>
        <button type="button" aria-label="Previous match" title="Previous match (Shift+Enter)" onClick={() => step(-1)} disabled={offsets.length < 2}><IconDown aria-hidden /></button>
        <button type="button" aria-label="Next match" title="Next match (Enter)" onClick={() => step(1)} disabled={offsets.length < 2}><IconDown aria-hidden /></button>
        <button type="button" aria-label="Close find" onClick={close}><IconClose aria-hidden /></button>
      </div>}
      <pre ref={pre} dir="ltr" tabIndex={0} aria-label={label} className={wrap ? "wrapped" : ""} style={{ fontSize: size }}
        onScroll={terminal ? ({ currentTarget: el }) => {
          atEnd.current = el.scrollHeight - el.clientHeight - el.scrollTop < 2;
        } : undefined}>
        <Lines text={text} count={count} numbered={!terminal} offsets={offsets} length={query?.length ?? 0} current={current} />
      </pre>
      <div className="reader-tools">
        <button type="button" ref={toggle} className="reader-search" aria-label="Find text" title="Find text" aria-keyshortcuts="Control+F Meta+F" aria-expanded={open}
          onClick={() => open ? close() : setQuery("")}><IconSearch aria-hidden /><span>Find</span></button>
        <button type="button" className="reader-wrap" aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M3 5h18M3 11h14a3.5 3.5 0 0 1 0 7h-5m3-3-3 3 3 3M3 18h4" />
          </svg>
          Wrap lines
        </button>
        <div role="group" aria-label="Text size">
          <button type="button" aria-label="Smaller text" disabled={size <= 12} onClick={() => setSize(size - 1)}><IconMinus aria-hidden /></button>
          <button type="button" aria-label="Reset text size" title="Reset text size" onClick={() => setSize(defaultSize)}>{size}px</button>
          <button type="button" aria-label="Larger text" disabled={size >= 22} onClick={() => setSize(size + 1)}><IconPlus aria-hidden /></button>
        </div>
      </div>
    </>
  );
}

export function CodeReader({ snippet, onClose, terminal = false }: { snippet: Snippet; onClose: () => void; terminal?: boolean }) {
  const { language, text } = snippet;
  const count = useMemo(() => countLines(text), [text]);

  return (
    <Sheet fitKeyboard label={terminal ? "Terminal snapshot" : "Code viewer"}
      className={terminal ? "code-reader terminal-reader" : "code-reader"} onClose={onClose}>
      <div className="reader-heading">
        <IconTerminal aria-hidden />
        <div>
          <h2>{language}</h2>
          <span>{count.toLocaleString()} {count === 1 ? "line" : "lines"}</span>
        </div>
        <CopyButton text={text} className="reader-copy" showLabel />
        <button type="button" aria-label={terminal ? "Close terminal snapshot" : "Close code viewer"} onClick={onClose}><IconClose aria-hidden /></button>
      </div>
      <ReaderText text={text} count={count} label={terminal ? language : "Code"} terminal={terminal} />
    </Sheet>
  );
}
