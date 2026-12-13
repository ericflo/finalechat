import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { InboxPreview } from "../screens/Inbox";
import { dragOrigin, settleTiming, trackDrag } from "../lib/drag";
import { goBack } from "../lib/router";
import { showListPreview } from "../lib/listPreview";
import { sheetsOpen } from "./Common";
import { IconActivity, IconBookmark, IconInbox, IconSearch } from "./Icons";
import "./swipe-back.css";

const destinations = {
  "/": ["Inbox", IconInbox],
  "/board": ["Watchlist", IconActivity],
  "/saved": ["Saved messages", IconBookmark],
  "/search": ["Message search", IconSearch],
} as const;

type Destination = keyof typeof destinations;

// Decide once at touch-down. Crossing a message during a pull must
// never turn Back into Reply. An idle composer is a large, easy target,
// while a focused field or a draft keeps native caret and selection gestures.
function canStart(target: Element | null) {
  if (!target) return false;
  if (target instanceof HTMLTextAreaElement) {
    return target.matches(".composer textarea") && !target.value && target !== document.activeElement;
  }
  return !target.closest(
    "a, button, input, select, label, summary, [contenteditable], [role=button], [role=dialog], [role=menu], " +
    "img, pre, table, .code-block, .table-block, .meta-strip, .bubble:not(.activity), .relay-bubble, .report-card, .screen-card",
  );
}

export function SwipeBack({ list, to }: { list: RefObject<HTMLDivElement | null>; to: Destination }) {
  const [liveInbox, setLiveInbox] = useState(false);
  const preview = useRef<HTMLDivElement>(null);
  const [label, Icon] = destinations[to];

  useLayoutEffect(() => {
    const transcript = list.current;
    const thread = transcript?.closest<HTMLElement>(".thread-layout");
    const under = preview.current;
    const listPreview = under?.querySelector<HTMLElement>(".swipe-list");
    if (!transcript || !thread || !under || !listPreview) return;

    let cancel: (() => void) | undefined;
    const start = (down: PointerEvent) => {
      if (cancel || !down.isPrimary || down.pointerType !== "touch" || sheetsOpen ||
          innerWidth >= 960 || !canStart(dragOrigin(down)) ||
          (visualViewport?.scale ?? 1) > 1 || window.getSelection()?.toString()) return;
      const width = innerWidth;
      const path = location.href;
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const controller = new AbortController();
      const options = { signal: controller.signal, passive: true };
      let dragging = false;
      const drag = trackDrag(down.clientX, down.timeStamp);
      let distance = 0;
      const animations: Animation[] = [];
      const reset = () => {
        controller.abort();
        for (const animation of animations) {
          animation.onfinish = null;
          animation.cancel();
        }
        if (!dragging) {
          cancel = undefined;
          return;
        }
        thread.classList.remove("swiping-back");
        thread.style.removeProperty("transform");
        under.style.removeProperty("transform");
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
      const reveal = (x: number) => offset(reduced ? 0 : Math.max(-14, (x - width) * .08));
      const move = (event: PointerEvent) => {
        if (event.pointerId !== down.pointerId || event.pointerType !== "touch") return;
        const dx = event.clientX - down.clientX;
        const dy = Math.abs(event.clientY - down.clientY);
        if (!dragging) {
          if (Math.max(Math.abs(dx), dy) < 10) return;
          if (dx < 1.65 * dy || event.timeStamp - down.timeStamp > 400 || window.getSelection()?.toString()) return reset();
          dragging = true;
          thread.classList.add("swiping-back");
          under.hidden = false;
          under.style.setProperty("--touch-y", down.clientY + "px");
          showListPreview(listPreview, to);
          if (!listPreview.firstChild && to === "/") setLiveInbox(true);
        }
        drag.move(event.clientX, event.timeStamp);
        distance = Math.min(width, Math.max(dx, 0));
        thread.style.transform = offset(distance);
        under.style.transform = reveal(distance);
      };

      const end = (event: PointerEvent) => {
        if (event.pointerId !== down.pointerId || event.pointerType !== "touch") return;
        if (!dragging || path !== location.href || sheetsOpen) return reset();
        controller.abort();
        // A thumb starting midway across the screen has less room
        // to travel. Keep a deliberate minimum even near the far side.
        const threshold = Math.min(width * .36, 220, Math.max(68, (width - down.clientX) * .55));
        const released = drag.release(event.clientX, event.timeStamp, threshold);
        const commit = released.commit && Math.abs(event.clientY - down.clientY) < event.clientX - down.clientX &&
          !window.getSelection()?.toString();
        const finish = () => {
          if (commit && path === location.href && !sheetsOpen) goBack(to, { alreadyAnimated: true });
          else reset();
        };
        if (reduced) return finish();
        const target = commit ? width : 0;
        const timing = settleTiming(target - distance, released.speed);
        const slide = thread.animate([{ transform: offset(distance) }, { transform: offset(target) }], timing);
        animations.push(slide, under.animate([{ transform: reveal(distance) }, { transform: reveal(target) }], timing));
        slide.onfinish = finish;
      };
      window.addEventListener("pointermove", move, options);
      window.addEventListener("pointerup", end, options);
      window.addEventListener("pointercancel", reset, options);
      window.addEventListener("pointerdown", reset, { ...options, capture: true });
      window.addEventListener("blur", reset, options);
      window.addEventListener("resize", reset, options);
      window.addEventListener("scroll", reset, options);
    };
    thread.addEventListener("pointerdown", start, { passive: true });
    return () => {
      cancel?.();
      thread.removeEventListener("pointerdown", start);
    };
  }, [list, to]);

  return createPortal(
    <div ref={preview} hidden inert aria-hidden className="swipe-back">
      <div className="swipe-list" />
      {liveInbox ? <InboxPreview /> : <div className="swipe-label"><Icon />{label}</div>}
    </div>, document.body);
}
