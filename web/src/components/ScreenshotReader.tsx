import { useLayoutEffect, useRef, useState } from "react";
import type { Attachment } from "../lib/types";
import { IconBack, IconDown, IconDownload, IconRefresh } from "./Icons";
import "./screenshot-reader.css";

// The regular viewer fits the whole image and uses the wheel to zoom.
// Give long captures a native scroll surface and request the original only
// on demand, so a compressed display copy doesn't obscure small lettering.
export function ScreenshotReader({ item, draft, onDone }: { item: Attachment; draft?: boolean; onDone: () => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const ratio = useRef(0);
  const scrollRange = useRef(0);
  const [scrollable, setScrollable] = useState(false);
  const [percent, setPercent] = useState(0);
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  const ready = state === "loaded";

  useLayoutEffect(() => { scroller.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    if (!ready) return;
    const el = scroller.current!;
    // Keep the same part of the screenshot in view when the device rotates.
    const update = () => {
      scrollRange.current = el.scrollHeight - el.clientHeight;
      el.scrollTop = ratio.current * scrollRange.current;
      setScrollable(scrollRange.current > 0);
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(el);
    return () => resize.disconnect();
  }, [ready]);

  function seek(fraction: number) {
    ratio.current = fraction;
    setPercent(Math.round(100 * fraction));
    scroller.current!.scrollTop = fraction * scrollRange.current;
  }

  return (
    <div className="screenshot-reader">
      <div className="viewer-bar">
        <button type="button" className="icon-btn" onClick={onDone} aria-label="Back to image" title="Back to image (Esc)">
          <IconBack aria-hidden />
        </button>
        <div className="viewer-title">
          <div title={item.filename}>{item.filename}</div>
          <div className="att-meta">{scrollable ? "Scroll to read" : "Original image"}</div>
        </div>
        {!draft && <a className="icon-btn" href={item.url} download={item.filename} target="_blank" rel="noopener" aria-label="Download" title="Download original">
          <IconDownload aria-hidden />
        </a>}
      </div>
      <div className="screenshot-scroll" tabIndex={0} ref={scroller} role="region" aria-label="Full screenshot"
        onKeyDown={event => {
          if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !scrollable) return;
          // A compositor-driven PageDown can keep moving after a slider
          // seek. Move immediately, retaining some overlap for context.
          if (event.key === "PageDown" || event.key === "PageUp") {
            event.preventDefault();
            const el = event.currentTarget;
            el.scrollBy({ top: el.clientHeight * (event.key === "PageDown" ? 0.9 : -0.9), behavior: "instant" });
          }
        }}
        onScroll={event => {
          const el = event.currentTarget;
          const distance = el.scrollHeight - el.clientHeight;
          // A smaller scroll range can clamp the old offset and fire a scroll
          // before ResizeObserver runs. That is not a new reading position.
          if (distance <= 0 || distance !== scrollRange.current) return;
          ratio.current = Math.max(0, Math.min(1, el.scrollTop / distance));
          setPercent(Math.round(100 * ratio.current));
        }}>
        {state === "failed" ? (
          <div className="screenshot-state">
            <span role="status">Couldn’t load the original image.</span>
            <button type="button" onClick={() => {
              scroller.current?.focus({ preventScroll: true });
              setState("loading");
            }}><IconRefresh aria-hidden />Try again</button>
          </div>
        ) : (
          <>
            {!ready && <div className="screenshot-state" role="status"><span className="spinner" />Loading original…</div>}
            <img src={item.url} alt={item.filename} width={item.width} height={item.height} hidden={!ready}
              onLoad={() => setState("loaded")} onError={() => setState("failed")} />
          </>
        )}
      </div>
      {scrollable && <div className="viewer-controls">
        <button type="button" className="icon-btn" aria-label="Top of screenshot" title="Top of screenshot"
          onClick={() => seek(0)}><IconDown aria-hidden /></button>
        <input type="range" aria-label="Screenshot position" min={0} max={100} value={percent}
          aria-valuetext={percent + "%"} onChange={event => seek(event.currentTarget.valueAsNumber / 100)} />
        <span aria-hidden>{percent}%</span>
        <button type="button" className="icon-btn" aria-label="Bottom of screenshot" title="Bottom of screenshot"
          onClick={() => seek(1)}><IconDown aria-hidden /></button>
      </div>}
    </div>
  );
}
