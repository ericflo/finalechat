import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentPropsWithoutRef } from "react";
import { createPortal } from "react-dom";
import { fitToKeyboard } from "../lib/fitToKeyboard";
import type { Attachment } from "../lib/types";
import { countLines, ReaderText } from "./CodeReader";
import { CopyButton } from "./Common";
import { IconClose, IconDownload, IconFile } from "./Icons";
import "./text-preview.css";

const maxBytes = 1024 * 1024;
const textExtension = /\.(txt|log|md|mdx|csv|tsv|json|jsonl|toml|ya?ml|xml|ini|conf|diff|patch|sql|sh|py|go|rs|rb|java|c|h|cpp|hpp|cs|swift|kt|[cm]?[jt]sx?|html?|css|scss)$/i;

type Source = Attachment | File;

const filename = (file: Source) => file instanceof File ? file.name : file.filename;

export function canPreviewText(file: Source) {
  if (file.size > maxBytes || (!(file instanceof File) && file.kind !== "file")) return false;
  const type = file instanceof File ? file.type : file.content_type;
  return type?.startsWith("text/") || type === "application/json" || textExtension.test(filename(file));
}

type Result = { text: string } | { error: string; retry?: boolean };

// The extension only controls whether Preview is offered. Interpret the
// downloaded bytes as plain text, never as HTML, Markdown, or a document.
async function readFile(source: string | File, signal: AbortSignal): Promise<Result> {
  if (source instanceof File) {
    if (!canPreviewText(source)) return { error: "This file cannot be previewed." };
    return decode(new Uint8Array(await source.arrayBuffer()), true);
  }
  const response = await fetch(source, { signal, mode: "same-origin", redirect: "error" });
  if (response.status === 404) return { error: "This file is no longer available." };
  if (!response.ok || !response.body) throw new Error("Could not fetch file");
  const reader = response.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > maxBytes) {
      await reader.cancel();
      return { error: "This file is too large to preview." };
    }
    bytes.set(value, length);
    length += value.length;
  }
  return decode(bytes.subarray(0, length), false);
}

function decode(bytes: Uint8Array, local: boolean): Result {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!text.includes("\0")) return { text };
  } catch { /* An invalid sequence is not a network failure. */ }
  return { error: "Only UTF-8 text files can be previewed." + (local ? "" : " Download the original to open it.") };
}

type PreviewProps = ComponentPropsWithoutRef<"button"> & { file: Source };

export function TextPreviewButton({ file, children, ...props }: PreviewProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button {...props} type="button" aria-label={`Preview ${filename(file)}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && createPortal(<TextPreview key={file instanceof File ? file.name : file.id} file={file} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function TextPreview({ file, onClose }: { file: Source; onClose: () => void }) {
  const source = file instanceof File ? file : file.url;
  const dialog = useRef<HTMLDialogElement>(null);
  const [result, setResult] = useState<Result>();
  const [attempt, setAttempt] = useState(0);
  const [copyFailed, setCopyFailed] = useState(false);
  const text = result && "text" in result ? result.text : "";
  const count = useMemo(() => countLines(text), [text]);

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const reset = fitToKeyboard(el);
    return () => { reset?.(); el.close(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(() => {
      void readFile(source, signal).then(value => {
        if (!signal.aborted) setResult(value);
      }).catch(() => {
        if (!signal.aborted) setResult({ error: "Couldn’t load this preview.", retry: true });
      });
    }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [source, attempt]);

  return (
    <dialog ref={dialog} className="code-reader text-preview" aria-label="File preview"
      onCancel={e => { e.preventDefault(); onClose(); }}
      onClick={e => { if (e.target === dialog.current) onClose(); }}>
      <div className="sheet">
        <div className="reader-heading">
          <IconFile aria-hidden />
          <div>
            <h2 dir="auto" title={filename(file)}>{filename(file)}</h2>
            {text && <span>{count.toLocaleString()} {count === 1 ? "line" : "lines"} · UTF-8</span>}
          </div>
          {text && <CopyButton text={text} className="reader-copy" label="Copy file contents" onResult={ok => setCopyFailed(!ok)} />}
          {!(file instanceof File) && <a href={file.url} download={file.filename} target="_blank" rel="noopener" aria-label="Download original" title="Download original"><IconDownload /></a>}
          <button aria-label="Close file preview" type="button" onClick={onClose}><IconClose aria-hidden /></button>
        </div>
        {copyFailed && <div className="file-copy-error" role="alert">Couldn’t copy. Select the text to copy it manually.</div>}
        {text ? <ReaderText text={text} count={count} label="File contents" /> : (
          <div className="file-reader-status" role="status">
            {!result ? "Loading preview…" : "error" in result ? result.error : "This file is empty."}
            {result && "error" in result && result.retry && <button type="button" onClick={() => {
              setResult(undefined);
              setAttempt(n => n + 1);
            }}>Retry</button>}
          </div>
        )}
      </div>
    </dialog>
  );
}
