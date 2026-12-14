import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, APIError } from "../lib/api";
import { renderMarkdown, renderText } from "../lib/markdown";
import { scrollToPassage } from "../lib/passage";
import type { LinkedQuote } from "../lib/reply";
import { getState, onMessageRemoved } from "../lib/store";
import { fullDateTime } from "../lib/time";
import type { Attachment, Message } from "../lib/types";
import { AttachmentList, ImageViewer } from "./Attachments";
import { Sheet, Spinner } from "./Common";
import { IconChevron, IconClose } from "./Icons";
import { useMarkdownActions } from "./MarkdownActions";
import "./original-message.css";

type Props = {
  thread: string;
  source: LinkedQuote;
  onClose: () => void;
  onJump: (id: string) => void;
};

function available(m: Message, thread: string, id: string) {
  return !m.deleted && m.id === id && m.thread_id === thread && m.sender === "agent";
}

// Fetch an older source independently of history. A stale response must
// never replace a removal event or appear over the next conversation.
export function OriginalMessage({ thread, source, onClose, onJump }: Props) {
  const { replyTo, quote } = source;
  const [result, setResult] = useState<Message | "missing" | "error" | undefined>(
    () => getState().messages[thread]?.find(m => available(m, thread, replyTo)),
  );
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const unsubscribe = onMessageRemoved((owner, id) => {
      if (owner !== thread || id !== replyTo) return;
      controller.abort();
      setResult("missing");
    });
    if (!result) {
      void api.getMessage(replyTo, signal).then(({ message }) => {
        if (!signal.aborted) setResult(available(message, thread, replyTo) ? message : "missing");
      }).catch(error => {
        if (!signal.aborted) setResult(error instanceof APIError && error.status === 404 ? "missing" : "error");
      });
    }
    return () => { controller.abort(); unsubscribe(); };
  }, [thread, replyTo, result]);

  const message = typeof result === "object" ? result : undefined;
  return (
    <Sheet className="original-message" label="Original message" onClose={onClose}>
      <div className="sheet-title">
        <div>Original message
          {message && <time dateTime={message.created_at}>{fullDateTime(message.created_at)}</time>}
        </div>
        <button className="icon-btn" type="button" aria-label="Close" onClick={onClose}><IconClose aria-hidden /></button>
      </div>
      {message ? (
        <>
          <OriginalContent message={message} quote={quote} />
          <button className="original-jump" type="button" onClick={() => onJump(replyTo)}>
            Show in thread <IconChevron aria-hidden />
          </button>
        </>
      ) : (
        <div role="status">
          {!result && <Spinner />}
          {result && <blockquote dir="auto">{quote}</blockquote>}
          {result === "missing" && "The original message is no longer available in this thread."}
          {result === "error" && <>Couldn’t load this message. <button className="btn" onClick={() => setResult(undefined)}>Retry</button></>}
        </div>
      )}
    </Sheet>
  );
}

export function OriginalContent({ message, quote, pattern }: {
  message: Message; quote?: string; pattern?: RegExp | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const markdown = useMarkdownActions();
  const [viewing, setViewing] = useState<{ items: Attachment[]; index: number } | null>(null);
  const html = useMemo(() => ({
    __html: message.format === "markdown" ? renderMarkdown(message.body) : renderText(message.body),
  }), [message]);
  useLayoutEffect(() => {
    const el = ref.current!;
    const needle = pattern ?? quote;
    if (!needle) return;
    const marks = markPassage(el, needle);
    if (!marks.length) return;
    const first = marks[0]!;
    if (pattern) {
      const range = document.createRange();
      range.selectNodeContents(first);
      scrollToPassage(range, el);
    } else {
      const rect = first.getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      if (rect.bottom > bounds.bottom) el.scrollTop += rect.top - bounds.top - bounds.height / 3;
    }
    return () => { for (const mark of marks) mark.replaceWith(...mark.childNodes); };
  }, [quote, pattern, html]);

  return (
    <>
      <div ref={ref} className="original-content" tabIndex={0} onClick={markdown.onClick}>
        <div className="md" dir={message.format === "text" ? "auto" : undefined} dangerouslySetInnerHTML={html} />
        {!!message.attachments?.length && <AttachmentList items={message.attachments} onOpen={(items, index) => setViewing({ items, index })} />}
      </div>
      {markdown.reader}
      {viewing && <ImageViewer {...viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

// Match across inline formatting. Use one mark per text node so links,
// emphasis and the reader controls keep their structure. Never parse the
// selected text as HTML or change the transcript's cached markup.
function markPassage(el: HTMLElement, needle: string | RegExp) {
  const marks: HTMLElement[] = [];
  // Reply collapses whitespace, including selections spanning paragraphs.
  // Treat a plain-text <br> as a line break, then translate the normalized
  // match back to the original text offsets without rewriting any markup.
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const parts: (Text | HTMLBRElement)[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if ((node instanceof Text || node instanceof HTMLBRElement) &&
        !node.parentElement?.closest(".code-head, .table-head")) parts.push(node);
  }
  const body = parts.map(node => node instanceof Text ? node.data : "\n").join("");
  const normalized = body.replace(/\s+/g, " ");
  const hit = needle instanceof RegExp ? needle.exec(normalized) : null;
  const text = typeof needle === "string" ?
    (needle.endsWith("…") ? needle.slice(0, -1) : needle).replace(/\s+/g, " ").trim() : hit?.[0];
  if (!text) return marks;
  let match = hit?.index ?? normalized.indexOf(text);
  if (match < 0) return marks;
  let end = match + text.length;
  for (const space of body.matchAll(/\s{2,}/g)) {
    if (space.index >= end) break;
    const extra = space[0].length - 1;
    if (space.index < match) match += extra;
    end += extra;
  }
  let offset = 0;
  for (const node of parts) {
    if (offset >= end) break;
    if (node instanceof HTMLBRElement) { offset++; continue; }
    const next = offset + node.length;
    if (next > match && node.length) {
      const range = document.createRange();
      range.setStart(node, Math.max(0, match - offset));
      range.setEnd(node, Math.min(node.length, end - offset));
      const mark = document.createElement("mark");
      mark.className = "quoted-passage";
      range.surroundContents(mark);
      marks.push(mark);
    }
    offset = next;
  }
  return marks;
}
