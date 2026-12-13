import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useCodeActions } from "./CodeReader";
import { formatMarkdown, type Format } from "../lib/formatting";
import { renderMarkdown } from "../lib/markdown";
import { Avatar, Sheet } from "./Common";
import { IconAttach, IconCheck, IconEdit } from "./Icons";
import "./reply-editor.css";

const actions: { format: Format; label: string; glyph: React.ReactNode; shortcut?: string }[] = [
  { format: "bold", label: "Bold", glyph: <b>B</b>, shortcut: "B" },
  { format: "italic", label: "Italic", glyph: <i>I</i>, shortcut: "I" },
  { format: "heading", label: "Heading", glyph: <>H<sub>2</sub></> },
  { format: "bullet", label: "Bulleted list", glyph: <svg viewBox="0 0 20 20">
    <path d="M7 5h10M7 10h10M7 15h10" />
    <path strokeWidth="2.8" d="M3 5h.1M3 10h.1M3 15h.1" />
  </svg> },
  { format: "quote", label: "Block quote", glyph: <svg viewBox="0 0 20 20">
    <path d="M3 3v14M7 6h10M7 10h10M7 14h6" />
  </svg> },
  { format: "code", label: "Inline code", glyph: <svg viewBox="0 0 20 20">
    <path d="m6 5-5 5 5 5m8-10 5 5-5 5M12 3 8 17" />
  </svg> },
  { format: "block", label: "Code block", glyph: <svg viewBox="0 0 20 20">
    <rect x="1.5" y="3" width="17" height="14" rx="3" />
    <path d="m5 7 3 3-3 3m5 0h4" />
  </svg> },
];

export type SelectionRange = { start: number; end: number };

type Props = {
  recipient: string;
  text: string;
  files: string[];
  selection: SelectionRange;
  onChange: (text: string) => void;
  onClose: (selection: SelectionRange) => void;
};

function DraftPreview({ text }: { text: string }) {
  const code = useCodeActions();
  const source = useDeferredValue(text.trim());
  const html = useMemo(() => renderMarkdown(source, "draft"), [source]);
  return source ? (
    <>{code.reader}<div className="md" onClick={code.onClick} dangerouslySetInnerHTML={{ __html: html }} /></>
  ) : <p className="preview-empty">Your formatted reply will appear here.</p>;
}

export function ReplyEditor({ recipient, text, files, selection, onChange, onClose }: Props) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const count = Array.from(text).length;
  const applyFormat = (format: Format) => {
    const el = input.current;
    if (!el) return;
    const before = el.value;
    const edit = formatMarkdown(before, el.selectionStart, el.selectionEnd, format);
    el.focus({ preventScroll: true });
    el.setSelectionRange(edit.from, edit.to);
    // Use a native text edit where available so Undo includes the toolbar.
    // Only insert literal text, never HTML.
    if (!document.execCommand?.("insertText", false, edit.insert) && el.value === before) {
      el.setRangeText(edit.insert, edit.from, edit.to);
    }
    onChange(el.value);
    el.setSelectionRange(edit.start, edit.end);
  };
  const handleKeys = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) {
      e.stopPropagation();
      return;
    }
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
    const key = e.key.toLowerCase();
    if (key === "b" || key === "i") {
      e.preventDefault();
      applyFormat(key === "b" ? "bold" : "italic");
    }
  };
  const close = () => {
    const el = input.current;
    onClose(el ? { start: el.selectionStart, end: el.selectionEnd } : selection);
  };
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(selection.start, selection.end);
  }, [selection]);

  // On touch devices the keyboard can resize only the visual viewport.
  // Leave browser pinch zoom alone.
  useLayoutEffect(() => {
    const backdrop = input.current?.closest<HTMLElement>(".sheet-backdrop");
    const viewport = window.visualViewport;
    if (!backdrop || !viewport) return;
    const fit = () => {
      if (viewport.scale !== 1) return;
      backdrop.style.height = viewport.height + "px";
      backdrop.style.top = viewport.offsetTop + "px";
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, []);

  return (
    <Sheet label="Edit reply" className="reply-editor" onClose={close}>
      <div className="editor-heading">
        <Avatar name={recipient} small />
        <div className="editor-title">
          <h2>Edit reply</h2>
          <span>To <bdi>{recipient}</bdi></span>
        </div>
        <button type="button" className="btn primary small" onClick={close}><IconCheck aria-hidden />Done</button>
      </div>
      <div className="editor-modes" role="group" aria-label="Editor view">
        <button type="button" aria-pressed={!preview} onClick={() => {
          setPreview(false);
          requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
        }}><IconEdit aria-hidden />Write</button>
        <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>Preview</button>
      </div>
      <div className={`editor-panes${preview ? " show-preview" : ""}`}>
        <section className="editor-write">
          <div className="editor-controls" role="group" aria-label="Text formatting">
            {actions.map(({ format, label, glyph, shortcut }) =>
              <button type="button" key={format} className={`format-${format}`} aria-label={label}
                title={shortcut ? `${label} (Ctrl/⌘ ${shortcut})` : label}
                aria-keyshortcuts={shortcut ? `Control+${shortcut} Meta+${shortcut}` : undefined}
                onMouseDown={e => e.preventDefault()} onClick={() => applyFormat(format)}>
                <span aria-hidden>{glyph}</span>
              </button>
            )}
          </div>
          <textarea ref={input} dir="auto" aria-label="Reply text" placeholder="Write your reply…" value={text}
            onChange={e => onChange(e.target.value)}
            onKeyDown={handleKeys} />
        </section>
        <section className="editor-preview" aria-label="Markdown preview">
          <h3>Preview</h3>
          <div className="editor-render" tabIndex={0}><DraftPreview text={text} /></div>
        </section>
      </div>
      <footer>
        {files.length > 0 && <span className="editor-files" title={files.join(", ")}><IconAttach aria-hidden />
          <span>{files.join(", ")}</span></span>}
        <span>{count.toLocaleString()} {count === 1 ? "character" : "characters"}</span>
      </footer>
    </Sheet>
  );
}
