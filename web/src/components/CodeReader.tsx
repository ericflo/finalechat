import { memo, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { onMessageRemoved } from "../lib/store";
import { CopyButton, Sheet, copyCode } from "./Common";
import { IconClose, IconMinus, IconPlus, IconTerminal } from "./Icons";
import "./code-reader.css";

type Snippet = { language: string; text: string; source?: string };

// Markdown is sanitized before the toolbar is added. Read only plain
// text from the rendered block, never move HTML into a separate surface.
export function useCodeActions() {
  const [snippet, setSnippet] = useState<Snippet | null>(null);
  useEffect(() => {
    if (!snippet?.source) return;
    return onMessageRemoved((_thread, id) => {
      if (snippet.source === `message-${id}`) setSnippet(null);
    });
  }, [snippet]);
  const onClick = (e: React.MouseEvent) => {
    const button = (e.target as Element).closest<HTMLButtonElement>(".code-head button");
    const block = button?.closest(".code-block");
    const pre = block?.querySelector("pre");
    if (!button || !pre || !block) return;
    if (button.classList.contains("code-wrap")) {
      const wrap = button.getAttribute("aria-pressed") !== "true";
      button.setAttribute("aria-pressed", String(wrap));
      if (wrap) pre.scrollLeft = 0;
    } else if (button.classList.contains("code-expand")) {
      button.focus({ preventScroll: true });
      setSnippet({
        language: block.querySelector(".code-lang")?.textContent || "Code",
        text: pre.textContent ?? "",
        source: block.closest(".msg")?.id,
      });
    } else void copyCode(e);
  };
  const reader = snippet && createPortal(
    <CodeReader snippet={snippet} onClose={() => setSnippet(null)} />, document.body,
  );
  return { onClick, reader };
}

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

function CodeReader({ snippet, onClose }: { snippet: Snippet; onClose: () => void }) {
  const { language, text } = snippet;
  const [size, setSize] = useState(15);
  const [wrap, setWrap] = useState(true);
  const count = useMemo(() => {
    let n = text.endsWith("\n") ? 0 : 1;
    for (let i = 0; i < text.length; i++) if (text[i] === "\n") n++;
    return n;
  }, [text]);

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
      <pre dir="ltr" tabIndex={0} aria-label="Code" className={wrap ? "wrapped" : ""} style={{ fontSize: size }}>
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
    </Sheet>
  );
}
