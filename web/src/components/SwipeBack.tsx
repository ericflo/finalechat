import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { InboxPreview } from "../screens/Inbox";
import { listenForDrag, dragOrigin, settleTiming, trackDrag } from "../lib/drag";
import { goBack } from "../lib/router";
import { showListPreview } from "../lib/listPreview";
import { sheetsOpen } from "./Common";
import { IconInbox } from "./Icons";
import "./swipe-back.css";

// Native dialogs stay in the thread's DOM even in the browser's top layer.
// Leave the entire viewer (including its margins) and inline images alone.
function canStart(target: Element | null) {
  if (!target || target.closest("dialog, [role=dialog], [role=menu], [role=slider], input[type=range], .thread-sidebar, .pinned-reader")) return false;
  if (target.closest("img, .att-row, .quoted-image-window")) return false;
  if (target instanceof HTMLTextAreaElement && target.selectionStart !== target.selectionEnd) return false;
  for (let node: Element | null = target; node && !node.matches(".thread-layout"); node = node.parentElement) {
    if (node.scrollLeft > 0 && node.scrollWidth > node.clientWidth) return false;
  }
  return true;
}

export function SwipeBack({ list }: { list: RefObject<HTMLDivElement | null> }) {
  const [liveInbox, setLiveInbox] = useState(false);
  const preview = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const transcript = list.current;
    const thread = transcript?.closest<HTMLElement>(".thread-layout");
    const under = preview.current;
    const listPreview = under?.querySelector<HTMLElement>(".swipe-list");
    if (!transcript || !thread || !under || !listPreview) return;

    let cancel: (() => void) | undefined;
    // An aborted pull can finish over its starting button. Suppress only
    // the compatibility click from that gesture, never the next tap.
    let pulled = false;
    const click = (event: MouseEvent) => {
      if (!pulled || !event.detail) return;
      event.preventDefault();
      event.stopPropagation();
      pulled = false;
    };
    const claim = (event: TouchEvent) => {
      if (pulled && event.cancelable && event.touches.length === 1) event.preventDefault();
    };
    const start = (down: PointerEvent) => {
      pulled = false;
      if (cancel || !down.isPrimary || down.pointerType !== "touch" || sheetsOpen ||
          !canStart(dragOrigin(down)) ||
          (visualViewport?.scale ?? 1) > 1 || window.getSelection()?.toString()) return;
      const width = innerWidth;
      const path = location.href;
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      // With a docked list, leave it in place as it dissolves into
      // the inbox. Only the conversation travels with the finger.
      const page = transcript.closest<HTMLElement>(".thread-sidebar + .thread-page");
      const moving = page ?? thread;
      let dragging = false;
      const drag = trackDrag(down.clientX, down.timeStamp);
      let distance = 0;
      const animations: Animation[] = [];
      const reset = () => {
        stop();
        thread.removeEventListener("touchmove", claim);
        for (const animation of animations) {
          animation.onfinish = null;
          animation.cancel();
        }
        if (!dragging) {
          cancel = undefined;
          return;
        }
        moving.classList.remove("swiping-back");
        moving.style.removeProperty("transform");
        under.style.removeProperty("transform");
        under.style.removeProperty("opacity");
        under.hidden = true;
        under.style.removeProperty("--touch-y");
        listPreview.replaceChildren();
        setLiveInbox(false);
        cancel = undefined;
      };
      cancel = reset;

      const offset = (x: number) => `translate3d(${x}px, 0, 0)`;
      // The thread follows the finger exactly. The list rises from
      // underneath with just enough parallax to keep titles readable.
      const reveal = (x: number) => ({
        transform: offset(reduced || page ? 0 : Math.max(-14, (x - width) * .08)),
        opacity: page ? Math.min(x / 64, 1) : 1,
      });
      const move = (event: PointerEvent) => {
        const dx = event.clientX - down.clientX;
        const dy = Math.abs(event.clientY - down.clientY);
        if (!dragging) {
          if (Math.max(Math.abs(dx), dy) < 10) return;
          if (dx < 1.65 * dy || event.timeStamp - down.timeStamp > 400 || window.getSelection()?.toString()) return reset();
          dragging = true;
          pulled = true;
          thread.addEventListener("touchmove", claim, { passive: false });
          moving.classList.add("swiping-back");
          under.hidden = false;
          under.style.setProperty("--touch-y", down.clientY + "px");
          showListPreview(listPreview);
          if (!listPreview.firstChild) setLiveInbox(true);
        }
        drag.move(event.clientX, event.timeStamp);
        distance = Math.min(width, Math.max(dx, 0));
        moving.style.transform = offset(distance);
        Object.assign(under.style, reveal(distance));
      };

      const end = (event: PointerEvent) => {
        if (!dragging || path !== location.href || sheetsOpen) return reset();
        // A thumb starting midway across the screen has less room
        // to travel. Keep a deliberate minimum even near the far side.
        const threshold = Math.min(width * .36, 220, Math.max(68, (width - down.clientX) * .55));
        const released = drag.release(event.clientX, event.timeStamp, threshold);
        const commit = released.commit && Math.abs(event.clientY - down.clientY) < event.clientX - down.clientX &&
          !window.getSelection()?.toString();
        const finish = () => {
          if (commit && path === location.href && !sheetsOpen) goBack("/", { alreadyAnimated: true });
          else reset();
        };
        if (reduced) return finish();
        const target = commit ? width : 0;
        const timing = settleTiming(target - distance, released.speed);
        const slide = moving.animate([{ transform: offset(distance) }, { transform: offset(target) }], timing);
        animations.push(slide, under.animate([reveal(distance), reveal(target)], timing));
        slide.onfinish = finish;
      };
      const stop = listenForDrag(down, move, end, reset);
    };
    thread.addEventListener("pointerdown", start, { passive: true });
    thread.addEventListener("click", click, true);
    return () => {
      cancel?.();
      thread.removeEventListener("pointerdown", start);
      thread.removeEventListener("click", click, true);
    };
  }, [list]);

  return createPortal(
    <div ref={preview} hidden inert aria-hidden className="swipe-back">
      <div className="swipe-list" />
      {liveInbox ? <InboxPreview /> : <div className="swipe-label"><IconInbox />Inbox</div>}
    </div>, document.body);
}
