import { useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import { settleTiming, trackDrag } from "../lib/drag";

// Only the handle owns this gesture. The list below it can scroll
// normally, and a drag never activates a button the pointer crosses.
export function SheetHandle({ close }: { close: RefObject<() => void> }) {
  const cancel = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => cancel.current?.(), []);

  const start = (down: ReactPointerEvent<HTMLDivElement>) => {
    if (!down.isPrimary || down.button !== 0 || cancel.current) return;
    const handle = down.currentTarget;
    const sheet = handle.parentElement;
    const shade = sheet?.parentElement;
    if (!sheet || !shade) return;
    down.preventDefault();
    if (down.isTrusted) handle.setPointerCapture(down.pointerId);
    const height = sheet.offsetHeight;
    // A tablet can present the same dialog in the middle of the screen.
    const bottom = shade.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top;
    const drag = trackDrag(down.clientY, down.timeStamp);
    const controller = new AbortController();
    const options = { passive: true, signal: controller.signal };
    let distance = 0;
    let fade: Animation | undefined;
    let slide: Animation | undefined;
    const restore = () => {
      controller.abort();
      if (slide) {
        slide.onfinish = null;
        slide.cancel();
      }
      fade?.cancel();
      sheet.style.removeProperty("translate");
      handle.classList.remove("pulling");
      cancel.current = null;
    };
    cancel.current = restore;
    const translate = (y: number) => `0 ${y}px`;
    const move = (event: PointerEvent) => {
      if (event.pointerId !== down.pointerId || event.pointerType !== down.pointerType) return;
      const dy = event.clientY - down.clientY;
      if (!fade) {
        if (Math.abs(dy) < 5) return;
        if (dy < 0 || dy < Math.abs(event.clientX - down.clientX)) return restore();
        handle.classList.add("pulling");
        fade = shade.animate([{ backgroundColor: getComputedStyle(shade).backgroundColor },
          { backgroundColor: "transparent" }], { duration: bottom, fill: "both" });
        fade.pause();
      }
      drag.move(event.clientY, event.timeStamp);
      distance = Math.max(0, Math.min(bottom, dy));
      sheet.style.translate = translate(distance);
      fade.currentTime = distance;
    };
    const end = (event: PointerEvent) => {
      if (event.pointerId !== down.pointerId || event.pointerType !== down.pointerType) return;
      if (!fade) return restore();
      controller.abort();
      const { speed, commit } = drag.release(event.clientY, event.timeStamp, Math.min(130, height * .3));
      const finish = () => {
        // The close handler may keep the sheet open (e.g. while saving).
        // Use the same path as Escape and always remove transient styles.
        if (commit) flushSync(close.current);
        if (cancel.current) restore();
      };
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return finish();
      const target = commit ? bottom : 0;
      const timing = settleTiming(target - distance, speed);
      const from = getComputedStyle(shade).backgroundColor;
      fade.cancel();
      fade = shade.animate([{ backgroundColor: from },
        { backgroundColor: commit ? "transparent" : getComputedStyle(shade).backgroundColor }], timing);
      slide = sheet.animate([{ translate: translate(distance) }, { translate: translate(target) }], timing);
      slide.onfinish = finish;
    };
    window.addEventListener("pointermove", move, options);
    window.addEventListener("pointerup", end, options);
    window.addEventListener("pointercancel", restore, options);
    window.addEventListener("pointerdown", restore, { ...options, capture: true });
    window.addEventListener("blur", restore, options);
    window.addEventListener("resize", restore, options);
  };
  return <div className="grabber" aria-hidden onPointerDown={start} />;
}
