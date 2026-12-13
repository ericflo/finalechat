import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { listenForDrag, settleTiming, trackDrag } from "../lib/drag";

// Touching a notification buys time to read it. Either direction dismisses
// it, but only when the gesture started away from its buttons.
export function useToastSwipe(dismiss: () => void) {
  const [held, setHeld] = useState(false);
  const cancel = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => cancel.current?.(), []);
  function begin(down: ReactPointerEvent<HTMLDivElement>) {
    if (down.pointerType !== "touch" || !down.isPrimary || cancel.current) return;
    const node = down.currentTarget;
    const canSwipe = !(down.target as Element).closest("button");
    const drag = trackDrag(0, down.timeStamp);
    const width = node.offsetWidth;
    let sign = 0;
    let x = 0;
    let slide: Animation | undefined;
    setHeld(true);
    const reset = () => {
      stop();
      if (slide) {
        slide.onfinish = null;
        slide.cancel();
      }
      node.style.removeProperty("translate");
      node.style.removeProperty("opacity");
      cancel.current = null;
      setHeld(false);
    };
    cancel.current = reset;
    const move = (e: PointerEvent) => {
      if (!canSwipe) return;
      const dx = e.clientX - down.clientX;
      if (!sign) {
        if (Math.abs(dx) < 6) return;
        if (Math.abs(dx) < Math.abs(e.clientY - down.clientY)) return reset();
        sign = Math.sign(dx);
      }
      x = sign * Math.max(0, dx * sign);
      drag.move(x * sign, e.timeStamp);
      node.style.translate = x + "px";
      node.style.opacity = String(1 - Math.min(.7, Math.abs(x) / width));
    };
    const end = (e: PointerEvent) => {
      if (!sign) return reset();
      const { speed, commit } = drag.release(sign * (e.clientX - down.clientX), e.timeStamp, Math.min(110, width * .35));
      const finish = commit ? dismiss : reset;
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return finish();
      const target = commit ? sign * (innerWidth + width) / 2 : 0;
      slide = node.animate([
        { translate: node.style.translate, opacity: node.style.opacity },
        { translate: target + "px", opacity: commit ? 0 : 1 },
      ], settleTiming(target - x, speed * sign));
      slide.onfinish = finish;
    };
    const stop = listenForDrag(down, move, end, reset);
  }
  return { held, begin };
}
