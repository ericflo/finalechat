import { memo, useMemo, useState } from "react";
import { CopyButton, Sheet } from "./Common";
import { IconClose, IconMinus, IconPlus, IconTerminal } from "./Icons";
import "./code-reader.css";

type Snippet = { language: string; text: string };

// Number the original lines, including empty ones. Pseudo-elements keep
// the numbers out of selections. Avoid thousands of nodes for a large log.
const Lines = memo(function Lines({ text, count }: { text: string; count: number }) {
  if (count > 2000) return <code>{text}</code>;
  const lines = text.split("\n");
  if (lines.length > count) lines.pop();
  return <code className="numbered">{lines.map((line, index) =>
    <span key={index} data-line={index + 1}>{line}{index < count - 1 || text.endsWith("\n") ? "\n" : ""}</span>
  )}</code>;
});

export function countLines(text: string) {
  let n = text.endsWith("\n") || !text ? 0 : 1;
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") n++;
  return n;
}

export function ReaderText({ text, count, label }: { text: string; count: number; label: string }) {
  const [size, setSize] = useState(15);
  const [wrap, setWrap] = useState(true);
  return (
    <>
      <pre dir="ltr" tabIndex={0} aria-label={label} className={wrap ? "wrapped" : ""} style={{ fontSize: size }}>
        <Lines text={text} count={count} />
      </pre>
      <div className="reader-tools">
        <button type="button" className="reader-wrap" aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M3 5h18M3 11h14a3.5 3.5 0 0 1 0 7h-5m3-3-3 3 3 3M3 18h4" />
          </svg>
          Wrap lines
        </button>
        <div role="group" aria-label="Text size">
          <button type="button" aria-label="Smaller text" disabled={size <= 12} onClick={() => setSize(size - 1)}><IconMinus aria-hidden /></button>
          <button type="button" aria-label="Reset text size" title="Reset text size" onClick={() => setSize(15)}>{size}px</button>
          <button type="button" aria-label="Larger text" disabled={size >= 22} onClick={() => setSize(size + 1)}><IconPlus aria-hidden /></button>
        </div>
      </div>
    </>
  );
}

export function CodeReader({ snippet, onClose }: { snippet: Snippet; onClose: () => void }) {
  const { language, text } = snippet;
  const count = useMemo(() => countLines(text), [text]);

  return (
    <Sheet label="Code viewer" className="code-reader" onClose={onClose}>
      <div className="reader-heading">
        <IconTerminal aria-hidden />
        <div>
          <h2>{language}</h2>
          <span>{count.toLocaleString()} {count === 1 ? "line" : "lines"}</span>
        </div>
        <CopyButton text={text} className="reader-copy" showLabel />
        <button type="button" aria-label="Close code viewer" onClick={onClose}><IconClose aria-hidden /></button>
      </div>
      <ReaderText text={text} count={count} label="Code" />
    </Sheet>
  );
}
