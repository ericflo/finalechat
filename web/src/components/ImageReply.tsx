import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { imageQuote, type ImagePoint } from "../lib/messageQuote";
import type { Attachment } from "../lib/types";
import { IconReply } from "./Icons";
import "./image-reply.css";

type Props = {
  stage: RefObject<HTMLDivElement | null>;
  item: Attachment;
  index: number;
  onCancel: () => void;
  onReply: (line: string) => void;
};

const pixel = (value: number, size: number) => Math.max(0, Math.min(size - 1, Math.floor(value)));

// Measure the rendered image, including pan and zoom. The displayed copy
// may have fewer pixels than the original whose coordinates we quote.
function measure(area: HTMLElement, image: HTMLImageElement) {
  if (!image.naturalWidth) return;
  const box = area.getBoundingClientRect();
  const { left, top, width, height } = image.getBoundingClientRect();
  if (!width || !height) return;
  return { left: left - box.left, top: top - box.top, width, height,
    areaWidth: box.width, areaHeight: box.height, src: image.currentSrc };
}

export function ImageReply({ stage, item, index, onCancel, onReply }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<ReturnType<typeof measure>>();
  const [point, setPoint] = useState<ImagePoint>();
  const [drag, setDrag] = useState<{ id: number; before?: ImagePoint }>();
  const { width = 0, height = 0 } = item;
  useLayoutEffect(() => {
    const el = area.current!;
    el.focus({ preventScroll: true });
    const body = stage.current!;
    const image = body.querySelector<HTMLImageElement>('.viewer-slide[aria-hidden="false"] img:not(.viewer-thumb)');
    if (!image || !width || !height) return;
    const update = () => setFrame(measure(el, image));
    update();
    const resize = new ResizeObserver(update);
    resize.observe(el);
    resize.observe(image);
    image.addEventListener("load", update);
    body.addEventListener("transitionend", update);
    return () => {
      resize.disconnect();
      image.removeEventListener("load", update);
      body.removeEventListener("transitionend", update);
    };
  }, [stage, width, height]);

  const select = (x: number, y: number, start = false) => {
    if (!frame) return false;
    const xRatio = (Math.max(0, Math.min(frame.areaWidth, x)) - frame.left) / frame.width;
    const yRatio = (Math.max(0, Math.min(frame.areaHeight, y)) - frame.top) / frame.height;
    if (start && (xRatio < 0 || yRatio < 0 || xRatio >= 1 || yRatio >= 1)) return false;
    setPoint({ x: pixel(xRatio * width, width), y: pixel(yRatio * height, height) });
    return true;
  };
  const quote = () => onReply(imageQuote(item, index, point));
  const marker = point && frame && {
    left: frame.left + (point.x + .5) * frame.width / width,
    top: frame.top + (point.y + .5) * frame.height / height,
  };

  return (
    <div className="image-reply">
      <div className="viewer-bar">
        <button type="button" onClick={onCancel}>Cancel</button>
        <div className="viewer-title">
          <div>{frame ? "Tap or drag to mark a spot" : "Quote image"}</div>
          <div className="att-meta" dir="auto">{item.filename}</div>
        </div>
        <button type="button" disabled={!point} onClick={() => {
          setPoint(undefined);
          area.current?.focus({ preventScroll: true });
        }}>Clear</button>
      </div>
      <div ref={area} className="point-area" tabIndex={0} role="group" aria-label="Mark a point"
        aria-description="Arrow keys move one pixel. Hold Shift to move ten. Enter adds the quote to your draft."
        onPointerDown={e => {
          if (!frame || drag || !e.isPrimary || e.button !== 0 || !select(e.nativeEvent.offsetX, e.nativeEvent.offsetY, true)) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag({ id: e.pointerId, before: point });
        }}
        onPointerMove={e => {
          if (drag?.id === e.pointerId) select(e.nativeEvent.offsetX, e.nativeEvent.offsetY);
        }}
        onPointerUp={e => {
          if (drag?.id !== e.pointerId) return;
          select(e.nativeEvent.offsetX, e.nativeEvent.offsetY);
          setDrag(undefined);
        }}
        onPointerCancel={e => {
          if (drag?.id !== e.pointerId) return;
          setPoint(drag.before);
          setDrag(undefined);
        }}
        onKeyDown={e => {
          if (e.altKey || e.metaKey || e.ctrlKey || drag) return;
          if (e.key === "Enter") {
            e.preventDefault();
            quote();
          } else if (frame && e.key.startsWith("Arrow")) {
            e.preventDefault();
            const step = e.shiftKey ? 10 : 1;
            const x = point?.x ?? Math.round((frame.areaWidth / 2 - frame.left) * width / frame.width);
            const y = point?.y ?? Math.round((frame.areaHeight / 2 - frame.top) * height / frame.height);
            setPoint({
              x: pixel(x + (e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0), width),
              y: pixel(y + (e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0), height),
            });
          }
        }}>
        {marker && <span className="image-marker" style={marker} />}
        {drag && marker && frame && (
          <div aria-hidden className="point-loupe" style={{
            left: Math.max(52, Math.min(frame.areaWidth - 52, marker.left)),
            top: marker.top > 148 ? marker.top - 96 : Math.min(frame.areaHeight - 48, marker.top + 96),
            backgroundImage: `url("${frame.src}")`,
            backgroundSize: `${frame.width * 2.5}px ${frame.height * 2.5}px`,
            backgroundPosition: `${44 - (marker.left - frame.left) * 2.5}px ${44 - (marker.top - frame.top) * 2.5}px`,
          }} />
        )}
      </div>
      <div className="viewer-controls">
        <output>{point ? `${point.x}, ${point.y} px` : "Whole image"}</output>
        <button type="button" onClick={quote}><IconReply aria-hidden />Quote {point ? "point" : "image"}</button>
      </div>
    </div>
  );
}
