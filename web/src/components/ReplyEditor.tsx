import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { renderMarkdown } from "../lib/markdown";
import { Avatar, copyCode, Sheet } from "./Common";
import { IconAttach, IconCheck, IconEdit } from "./Icons";
import "./reply-editor.css";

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
  const source = useDeferredValue(text.trim());
  const html = useMemo(() => renderMarkdown(source, "draft"), [source]);
  return source ? (
    <div className="md" onClick={copyCode} dangerouslySetInnerHTML={{ __html: html }} />
  ) : <p className="preview-empty">Your formatted reply will appear here.</p>;
}

export function ReplyEditor({ recipient, text, files, selection, onChange, onClose }: Props) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const count = Array.from(text).length;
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
          <h3>Write</h3>
          <textarea ref={input} dir="auto" aria-label="Reply text" placeholder="Write your reply…" value={text}
            onChange={e => onChange(e.target.value)}
            onKeyDown={e => { if (e.nativeEvent.isComposing) e.stopPropagation(); }} />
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
