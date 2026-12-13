import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { dragOrigin, listenForDrag } from "../lib/drag";
import type { Attachment } from "../lib/types";
import { FileName } from "./FileName";
import "./file-peek.css";

const step = 54;
type Preview = { index: number; start: number; x: number; y: number; width: number; height: number };

// Skimming past a tile should only cost its thumbnail. Upgrade once the
// reader pauses, keeping that thumbnail if the display copy is offline.
function PreviewImage({ file }: { file: Attachment }) {
  const [src, setSrc] = useState(file.thumb_url ?? file.url);
  useLayoutEffect(() => {
    const full = file.display_url ?? file.url;
    if (!file.thumb_url || file.thumb_url === full) return;
    const timer = setTimeout(() => setSrc(full), 120);
    return () => clearTimeout(timer);
  }, [file]);
  return <img className="peek-image" alt="" src={src}
    onError={() => { if (file.thumb_url) setSrc(file.thumb_url); }} />;
}

export function FilePeek({ gallery, images }: { gallery: RefObject<HTMLDivElement | null>; images: Attachment[] }) {
  const suppress = useRef(false);
  const [peek, setPeek] = useState<Preview | null>(null);
  useLayoutEffect(() => {
    const list = gallery.current!;
    const panel = list.closest("dialog")!;
    let stop: (() => void) | undefined;
    const cancel = () => {
      if (!stop) return;
      stop();
      stop = undefined;
      setPeek(null);
    };
    const press = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      suppress.current = false;
      if (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const tile = dragOrigin(e)?.closest<HTMLButtonElement>("button[data-peek]");
      if (!tile || !list.contains(tile)) return;
      const start = Number(tile.dataset.peek);
      const timer = window.setTimeout(() => {
        suppress.current = true;
        if (e.pointerType === "mouse" && e.isTrusted) tile.setPointerCapture(e.pointerId);
        const box = panel.getBoundingClientRect();
        const x = e.clientX - box.left;
        const y = e.clientY - box.top;
        setPeek({ start, index: start, x, y, width: box.width, height: box.height });
      }, 350);
      const detach = listenForDrag(e, move => {
        const dx = move.clientX - e.clientX;
        if (!suppress.current) {
          if (Math.hypot(dx, move.clientY - e.clientY) > 8) cancel();
          return;
        }
        const index = Math.max(0, Math.min(images.length - 1, start + Math.round(dx / step)));
        setPeek(old => old && old.index !== index ? { ...old, index } : old);
      }, cancel, cancel);
      stop = () => { window.clearTimeout(timer); detach(); };
    };
    // A touch can synthesize a click after release even when nothing
    // moved. The next press or a keyboard activation still opens normally.
    const click = (e: MouseEvent) => {
      if (suppress.current && e.detail) {
        e.preventDefault();
        e.stopPropagation();
        suppress.current = false;
      }
    };
    const menu = (e: MouseEvent) => { if (stop) e.preventDefault(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && stop) {
        e.preventDefault();
        cancel();
      }
    };
    const controller = new AbortController();
    const { signal } = controller;
    list.addEventListener("pointerdown", press, { signal });
    list.addEventListener("click", click, { capture: true, signal });
    list.addEventListener("contextmenu", menu, { signal });
    list.addEventListener("scroll", cancel, { signal });
    window.addEventListener("keydown", key, { capture: true, signal });
    return () => { controller.abort(); cancel(); };
  }, [gallery, images]);

  const file = peek && images[peek.index];
  if (!peek || !file) return null;
  const { start, index, x, y, width, height } = peek;
  const first = Math.max(0, start - Math.ceil(x / step));
  return (
    <div className="file-peek" aria-hidden="true">
      <div className="peek-frame" style={y > height / 2 ? { bottom: height - y + 42 } : { top: y + 42 }}>
        <PreviewImage key={file.id} file={file} />
        <div className="peek-caption">
          <FileName name={file.filename} compact match={null} />
          <span>{index + 1} / {images.length}</span>
        </div>
      </div>
      <div className="peek-strip" style={{ top: y, left: x + (first - start - .5) * step }}>
        {images.slice(first, start + 1 + Math.ceil((width - x) / step)).map((item, i) =>
          <span key={item.id} className={i + first === index ? "selected" : ""} style={{ width: step }}>
            <img src={item.thumb_url ?? item.url} alt="" />
          </span>
        )}
      </div>
    </div>
  );
}
