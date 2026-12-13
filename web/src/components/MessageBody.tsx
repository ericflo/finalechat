import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { renderMarkdown, renderText } from "../lib/markdown";
import { linkedQuote, quotePrefix, type LinkedQuote } from "../lib/reply";
import type { Message } from "../lib/types";
import { IconChevron } from "./Icons";
import "./message-body.css";

// Measure the natural body inside the clipped preview. Width changes, images,
// code wrapping and font loading can all change its height after first paint.
// A long transcript shares a single observer.
const measurements = new WeakMap<Element, (tall: boolean) => void>();
const foldAbove = 600;
let observer: ResizeObserver | undefined;

export function MessageBody({ message, searchHit, onQuote }: {
  message: Message; searchHit?: boolean; onQuote: (source: LinkedQuote) => void;
}) {
  const { format, sender } = message;
  const source = linkedQuote(message);
  const body = source ? message.body.slice(quotePrefix(source.quote).length) : message.body;
  // A new innerHTML assignment would destroy focused links, selections
  // and local code toolbar state on each fold or resize.
  const html = useMemo(() => ({
    __html: format === "markdown" ? renderMarkdown(body) : renderText(body),
  }), [format, body]);
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current!;
    setTall(el.offsetHeight > foldAbove);
    observer ??= new ResizeObserver(entries => {
      for (const entry of entries) {
        const height = entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height;
        measurements.get(entry.target)?.(height > foldAbove);
      }
    });
    measurements.set(el, setTall);
    observer.observe(el, { box: "border-box" });
    return () => {
      observer?.unobserve(el);
      measurements.delete(el);
    };
  }, [html]);

  useLayoutEffect(() => { if (searchHit) setExpanded(true); }, [searchHit]);
  const folded = tall && !expanded;
  return (
    <>
      <div className={folded ? "message-excerpt" : undefined} onFocus={event => {
        // Tab can reach a link or code toolbar below the fade.
        const target = event.target;
        if (!folded || target.getBoundingClientRect().bottom <= event.currentTarget.getBoundingClientRect().bottom - 48) return;
        setExpanded(true);
        requestAnimationFrame(() => {
          if (document.activeElement === target) target.scrollIntoView({ block: "center" });
        });
      }}>
        {source ? (
          <div id={id} ref={ref} className="md body">
            <blockquote className="linked-quote">
              <button type="button" aria-haspopup="dialog" title="View original message"
                aria-label={`View original message — ${source.quote}`} onClick={() => onQuote(source)}>
                <bdi>{source.quote}</bdi><IconChevron aria-hidden />
              </button>
            </blockquote>
            {body && <div className="md" dangerouslySetInnerHTML={html} />}
          </div>
        ) : (
          <div id={id} ref={ref} dir={format === "text" ? "auto" : undefined}
            className={sender === "system" ? "body" : "md body"} dangerouslySetInnerHTML={html} />
        )}
      </div>
      {tall && (
        <button type="button" className="message-fold" aria-controls={id} aria-expanded={expanded}
          onClick={() => {
            setExpanded(!expanded);
            if (expanded) requestAnimationFrame(() => ref.current?.closest(".msg")?.scrollIntoView({ block: "start" }));
          }}>
          <IconChevron aria-hidden />
          {expanded ? "Show less" : "Read full message"}
        </button>
      )}
    </>
  );
}
