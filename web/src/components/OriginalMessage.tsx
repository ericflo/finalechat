import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, APIError } from "../lib/api";
import { renderMarkdown, renderText } from "../lib/markdown";
import { readerPassages } from "../lib/readerPassages";
import { matchingFiles, revealFile, scrollToPassage } from "../lib/passage";
import type { LinkedQuote } from "../lib/reply";
import { getState, onMessageRemoved } from "../lib/store";
import { fullDateTime } from "../lib/time";
import type { Attachment, Message } from "../lib/types";
import { AttachmentList, ImageViewer } from "./Attachments";
import { Sheet, Spinner } from "./Common";
import { IconChevron, IconClose, IconDown } from "./Icons";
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

export function OriginalContent({ message, quote, pattern, occurrence = 0, onOccurrence }: {
  message: Message; quote?: string; pattern?: RegExp | null;
  occurrence?: number; onOccurrence?: (index: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const markdown = useMarkdownActions();
  const [viewing, setViewing] = useState<{ items: Attachment[]; index: number } | null>(null);
  const html = useMemo(() => ({
    __html: message.format === "markdown" ? renderMarkdown(message.body) : renderText(message.body),
  }), [message]);
  const [passages, setPassages] = useState<{
    text: ReturnType<typeof readerPassages>; files: ReturnType<typeof matchingFiles>;
  }>();
  const count = passages ? passages.text.count + passages.files.length : 0;
  const move = (by: number) => onOccurrence?.((occurrence + by + count) % count);
  useLayoutEffect(() => {
    const needle = pattern ?? quote;
    const el = ref.current!;
    setPassages(needle ? {
      text: readerPassages(el.querySelector<HTMLElement>(".md")!, needle),
      files: pattern ? matchingFiles(el, pattern) : [],
    } : undefined);
  }, [quote, pattern, html]);

  useLayoutEffect(() => {
    const el = ref.current!;
    if (!passages) return;
    const file = passages.files[occurrence - passages.text.count];
    if (file) return revealFile(file, "reader-hit", el).clear;
    const selected = passages.text.mark(occurrence);
    if (!selected) return;
    const { first, clear } = selected;
    if (pattern) {
      const range = document.createRange();
      range.selectNodeContents(first);
      scrollToPassage(range, el);
    } else {
      const rect = first.getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      if (rect.bottom > bounds.bottom) el.scrollTop += rect.top - bounds.top - bounds.height / 3;
    }
    return clear;
  }, [passages, occurrence, pattern]);

  return (
    <>
      {count > 1 && <div className="reader-hits" role="group" aria-label="Matches in this message">
        <button type="button" aria-label="Previous match in message" onClick={() => move(-1)}><IconDown aria-hidden /></button>
        <span role="status" aria-label={`Match ${occurrence + 1} of ${count}`}>{occurrence + 1}/<wbr />{count}</span>
        <button type="button" aria-label="Next match in message" onClick={() => move(1)}><IconDown aria-hidden /></button>
      </div>}
      <div ref={ref} className="original-content" tabIndex={0} onClick={markdown.onClick}
        aria-description={count > 1 ? "Enter moves to the next match. Shift Enter moves to the previous one." : undefined}
        onKeyDown={e => {
          if (count < 2 || e.key !== "Enter" || e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
          e.preventDefault();
          move(e.shiftKey ? -1 : 1);
        }}>
        <div className="md" dir={message.format === "text" ? "auto" : undefined} dangerouslySetInnerHTML={html} />
        {!!message.attachments?.length && <AttachmentList items={message.attachments} onOpen={(items, index) => setViewing({ items, index })} />}
      </div>
      {markdown.reader}
      {viewing && <ImageViewer {...viewing} onClose={() => setViewing(null)} />}
    </>
  );
}
