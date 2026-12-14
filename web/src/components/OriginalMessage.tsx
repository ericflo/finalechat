import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, APIError } from "../lib/api";
import { renderMarkdown, renderText } from "../lib/markdown";
import { quotedImage, type ImagePoint } from "../lib/messageQuote";
import { readerPassages } from "../lib/readerPassages";
import { matchingFiles, revealFile, scrollToPassage } from "../lib/passage";
import type { LinkedQuote } from "../lib/reply";
import { getState, onMessageRemoved } from "../lib/store";
import { fullDateTime } from "../lib/time";
import type { Attachment, Message } from "../lib/types";
import { AttachmentList, ImageViewer } from "./Attachments";
import { Sheet, Spinner } from "./Common";
import { IconChevron, IconClose, IconDown, IconMaximize } from "./Icons";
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
  const image = useMemo(() => quote && message.attachments ? quotedImage(quote, message.attachments) : undefined,
    [quote, message.attachments]);
  const files = image ? message.attachments?.filter(a => a.kind !== "image") : message.attachments;
  const [viewing, setViewing] = useState<{ items: Attachment[]; index: number; point?: ImagePoint } | null>(null);
  const html = useMemo(() => ({
    __html: message.format === "markdown" ? renderMarkdown(message.body) : renderText(message.body),
  }), [message]);
  const [passages, setPassages] = useState<{
    text: ReturnType<typeof readerPassages>; files: ReturnType<typeof matchingFiles>;
  }>();
  const count = passages ? passages.text.count + passages.files.length : 0;
  const move = (by: number) => onOccurrence?.((occurrence + by + count) % count);
  useLayoutEffect(() => {
    const needle = pattern ?? (image ? undefined : quote);
    const el = ref.current!;
    setPassages(needle ? {
      text: readerPassages(el.querySelector<HTMLElement>(".md")!, needle),
      files: pattern ? matchingFiles(el, pattern) : [],
    } : undefined);
  }, [quote, pattern, html, image]);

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
        {image && <QuotedImage key={image.item.id} item={image.item} point={image.point} index={image.index} count={image.items.length}
          onOpen={() => setViewing({ items: image.items, index: image.index, point: image.point })} />}
        <div className="md" dir={message.format === "text" ? "auto" : undefined} dangerouslySetInnerHTML={html} />
        {!!files?.length && <AttachmentList items={files} onOpen={(items, index) => setViewing({ items, index })} />}
      </div>
      {markdown.reader}
      {viewing && <ImageViewer {...viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

/** Give the referenced pixels enough space to be legible, even in a long
 * screenshot. The full gallery is still one tap away. */
function QuotedImage({ item, point, index, count, onOpen }: {
  item: Attachment; point?: ImagePoint; index: number; count: number; onOpen: () => void;
}) {
  const [src, setSrc] = useState(item.display_url ?? item.url);
  const { width, height } = item;
  const detail = point && width && height ? {
    "--ratio": width / height, "--size": Math.min(width, 1600) + "px",
    "--x": (point.x + .5) / width, "--y": (point.y + .5) / height,
  } as React.CSSProperties : undefined;
  return (
    <button type="button" className="quoted-image" aria-haspopup="dialog" onClick={onOpen}
      aria-label={`Open ${item.filename}${point ? ` at ${point.x}, ${point.y} px` : ""}`}>
      <span className="quoted-image-window">
        <span className={detail ? "quoted-image-detail" : "quoted-image-fit"} style={detail}>
          <img src={src} alt={item.filename} onError={() => setSrc(item.url)} />
          {detail && <span className="image-marker" />}
        </span>
      </span>
      <span className="quoted-image-info">
        {count > 1 && <span>{index + 1} / {count}</span>}
        <bdi>{item.filename}</bdi>
        {point && <span>{point.x}, {point.y} px</span>}
        <IconMaximize aria-hidden />
      </span>
    </button>
  );
}
