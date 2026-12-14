import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { dragOrigin, listenForDrag } from "../lib/drag";
import type { Attachment } from "../lib/types";
import { FileName } from "./FileName";
import "./file-peek.css";

export const peekStep = 54;
const holdMs = 350;
type Preview = { index: number; start: number; x: number; y: number; width: number; height: number; keyboard?: boolean };

// Skimming past a tile should only cost its thumbnail. Upgrade once the
// reader pauses, keeping that thumbnail if the display copy is offline.
function PreviewImage({ file }: { file: Attachment }) {
  const [src, setSrc] = useState(file.thumb_url);
  useLayoutEffect(() => {
    const full = file.display_url ?? file.url;
    if (file.thumb_url === full) return;
    const timer = setTimeout(() => setSrc(full), 120);
    return () => clearTimeout(timer);
  }, [file]);
  return src ? <img className="peek-image" alt="" src={src}
    onError={() => { if (file.thumb_url) setSrc(file.thumb_url); }} /> : null;
}

export function FilePeek({ gallery, images }: { gallery: RefObject<HTMLDivElement | null>; images: Attachment[] }) {
  const suppress = useRef(false);
  const heldSpace = useRef<HTMLButtonElement | null>(null);
  const [peek, setPeek] = useState<Preview | null>(null);
  useLayoutEffect(() => {
    const list = gallery.current!;
    const panel = list.closest("dialog");
    const bounds = () => panel?.getBoundingClientRect() ??
      { left: 0, top: 0, width: innerWidth, height: innerHeight };
    let stop: (() => void) | undefined;
    let keyboard: { tile: HTMLButtonElement; index: number } | null = null;
    const cancel = () => {
      if (!stop) return;
      stop();
      stop = undefined;
      keyboard = null;
      setPeek(null);
    };
    const press = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      cancel();
      suppress.current = false;
      if (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const tile = dragOrigin(e)?.closest<HTMLButtonElement>("button[data-peek]");
      if (!tile || !list.contains(tile)) return;
      const start = Number(tile.dataset.peek);
      const timer = window.setTimeout(() => {
        suppress.current = true;
        if (e.pointerType === "mouse" && e.isTrusted) tile.setPointerCapture(e.pointerId);
        const box = bounds();
        const x = e.clientX - box.left;
        const y = e.clientY - box.top;
        setPeek({ start, index: start, x, y, width: box.width, height: box.height });
      }, holdMs);
      // Claim only a horizontal swipe. Otherwise Chromium can swallow the
      // next tap on a tile to stop a fling, even though nothing scrolled.
      const claim = (event: TouchEvent) => {
        if (event.cancelable && event.touches.length === 1) event.preventDefault();
      };
      let sliding = false;
      const detach = listenForDrag(e, move => {
        const dx = move.clientX - e.clientX;
        const dy = move.clientY - e.clientY;
        if (!sliding && e.pointerType === "touch" && Math.abs(dx) > Math.max(8, 1.5 * Math.abs(dy))) {
          sliding = true;
          window.clearTimeout(timer);
          list.addEventListener("touchmove", claim, { passive: false });
        }
        if (!suppress.current) {
          if (!sliding && Math.hypot(dx, dy) > 8) cancel();
          return;
        }
        const index = Math.max(0, Math.min(images.length - 1, start + Math.round(dx / peekStep)));
        setPeek(old => old && old.index !== index ? { ...old, index } : old);
      }, cancel, cancel);
      // A pointer press doesn't always focus the tile (e.g. Safari).
      const escape = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        cancel();
      };
      window.addEventListener("keydown", escape, true);
      stop = () => {
        window.clearTimeout(timer);
        list.removeEventListener("touchmove", claim);
        window.removeEventListener("keydown", escape, true);
        detach();
      };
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
    const menu = (e: MouseEvent) => { if (stop && !keyboard) e.preventDefault(); };
    const showKeyboard = () => {
      if (!keyboard) return;
      const { tile, index } = keyboard;
      heldSpace.current = tile;
      const { width, height } = bounds();
      setPeek({ start: index, index, x: width / 2, y: height - 42, width, height, keyboard: true });
    };
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === "Escape" && stop) {
        e.preventDefault();
        return cancel();
      }
      if (e.shiftKey || e.metaKey || e.altKey || e.ctrlKey) return;
      if (keyboard && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        const next = keyboard.index + (e.key === "ArrowRight" ? 1 : -1);
        if (images[next]) keyboard.index = next;
        return showKeyboard();
      }
      if (keyboard && e.key === "Enter") {
        // Keep focus on the starting tile when the full viewer closes.
        e.preventDefault();
        const tile = list.querySelector<HTMLButtonElement>(`button[data-peek="${keyboard.index}"]`);
        cancel();
        tile?.click();
        return;
      }
      if (e.key !== " " || e.repeat || stop || !(e.target instanceof HTMLButtonElement) ||
          !list.contains(e.target) || !e.target.hasAttribute("data-peek")) return;
      keyboard = { tile: e.target, index: Number(e.target.dataset.peek) };
      heldSpace.current = null;
      const timer = window.setTimeout(showKeyboard, holdMs);
      // A thread can contain hundreds of grids. Only the one under the
      // pointer or keyboard needs to listen outside its own element.
      const active = new AbortController();
      for (const name of ["blur", "resize", "pointerdown"]) {
        window.addEventListener(name, cancel, { signal: active.signal });
      }
      stop = () => { window.clearTimeout(timer); active.abort(); };
    };
    // A short Space keeps the button's normal activation. A preview
    // consumes the release even if Escape already dismissed it.
    const release = (e: KeyboardEvent) => {
      if (e.key !== " ") return;
      if (heldSpace.current === e.target) e.preventDefault();
      heldSpace.current = null;
      if (keyboard) cancel();
    };
    const controller = new AbortController();
    const { signal } = controller;
    list.addEventListener("pointerdown", press, { signal });
    list.addEventListener("click", click, { capture: true, signal });
    list.addEventListener("contextmenu", menu, { signal });
    list.addEventListener("dragstart", e => { if (suppress.current) e.preventDefault(); }, { signal });
    list.addEventListener("scroll", cancel, { signal });
    list.addEventListener("focusout", () => { if (keyboard) cancel(); }, { signal });
    list.addEventListener("keydown", key, { capture: true, signal });
    list.addEventListener("keyup", release, { capture: true, signal });
    return () => { controller.abort(); cancel(); };
  }, [gallery, images]);

  if (!peek) return null;
  const preview = <ImagePeek images={images} peek={peek} />;
  // Keep the overlay above the sticky header, outside any message with
  // clipping or transforms. The files dialog already owns its top layer.
  return gallery.current?.closest("dialog") ? preview : createPortal(preview, document.body);
}

export function ImagePeek({ images, peek }: { images: Attachment[]; peek: Preview }) {
  const file = images[peek.index];
  if (!file) return null;
  const step = peekStep;
  const { start, index, x, y, width, height } = peek;
  const first = Math.max(0, start - Math.ceil(x / step));
  return (
    <div className="file-peek" aria-hidden={!peek.keyboard}>
      <div className="peek-frame" style={y > height / 2 ? { bottom: height - y + 42 } : { top: y + 42 }}>
        <PreviewImage key={file.id} file={file} />
        <div className="peek-caption" role="status">
          <FileName name={file.filename} compact match={null} />
          {images.length > 1 && <span>{index + 1} / {images.length}</span>}
          {peek.keyboard && <span className="peek-tip" aria-hidden>{images.length > 1 && "← → Browse · "}↵ Open</span>}
        </div>
      </div>
      {images.length > 1 && <div className="peek-strip" style={{ top: y, left: x + (first - start - .5) * step }}>
        {images.slice(first, start + 1 + Math.ceil((width - x) / step)).map((item, i) =>
          <span key={item.id} className={i + first === index ? "selected" : ""} style={{ width: step }}>
            {item.thumb_url ? <img src={item.thumb_url} alt="" /> : i + first + 1}
          </span>
        )}
      </div>}
    </div>
  );
}
