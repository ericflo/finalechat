import { useEffect, useRef, type RefObject } from "react";
import { startsBackSwipe } from "../lib/listPreview";
import { messageQuote } from "../lib/messageQuote";
import { IconReply } from "./Icons";
import "./swipe-reply.css";

const threshold = 64;

/** One gesture handler for the whole transcript, including older pages.
 * Let the browser own scroll, text selection, pinch and edge navigation. */
export function SwipeReply({ list, onReply }: { list: RefObject<HTMLDivElement | null>; onReply?: (quote: string) => void }) {
  const cue = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = list.current;
    const icon = cue.current;
    if (!root || !icon) return;

    let cancel: (() => void) | undefined;
    const start = (down: PointerEvent) => {
      if (down.pointerType !== "touch" || !down.isPrimary || down.clientX < 24 || down.clientX > innerWidth - 24) return;
      if (root.classList.contains("messages") && startsBackSwipe(down.clientX)) return;
      const target = down.target;
      if (!(target instanceof Element) || !target.closest(".msg.agent .body") ||
          target.closest("a, button, img, input, pre, table, .code-block, .table-block") || window.getSelection()?.toString()) return;
      const bubble = target.closest<HTMLElement>(".bubble, .report-card");
      const reply = bubble?.closest(".msg")?.querySelector<HTMLButtonElement>("button[data-reply]");
      if (!bubble || !reply) return;

      const controller = new AbortController();
      const options = { passive: true, signal: controller.signal };
      let dragging = false;
      let room = 0;
      let buzzed = false;
      const reset = () => {
        controller.abort();
        cancel = undefined;
        bubble.classList.remove("reply-dragging");
        bubble.style.removeProperty("--reply-offset");
        icon.classList.remove("dragging", "ready");
      };
      cancel = reset;
      const move = (event: PointerEvent) => {
        if (event.pointerId !== down.pointerId || event.pointerType !== "touch") return;
        const dx = event.clientX - down.clientX;
        const dy = Math.abs(event.clientY - down.clientY);
        if (!dragging) {
          if (Math.max(Math.abs(dx), dy) < 10) return;
          if (dx < dy * 1.5 || event.timeStamp - down.timeStamp > 400 || window.getSelection()?.toString()) return reset();
          dragging = true;
          const rect = bubble.getBoundingClientRect();
          room = Math.max(0, innerWidth - rect.right - 4);
          bubble.classList.add("reply-dragging");
          icon.style.left = Math.max(4, rect.left - Math.max(0, 40 - room)) + "px";
          icon.style.top = Math.max(rect.top + 18, Math.min(down.clientY, rect.bottom - 18)) + "px";
          icon.classList.add("dragging");
        }
        if (dx < 0 || dy > Math.max(36, dx)) return reset();
        const progress = Math.min(dx / threshold, 1);
        // Resist further travel after the cue lights up. On a narrow
        // phone keep even the widest bubble within the viewport.
        const offset = progress * Math.min(room, 46) + Math.min(10, Math.max(0, dx - threshold) / 5);
        bubble.style.setProperty("--reply-offset", Math.min(room, offset) + "px");
        icon.style.setProperty("--progress", String(progress));
        icon.classList.toggle("ready", dx >= threshold);
        if (!buzzed && dx >= threshold) {
          buzzed = true;
          navigator.vibrate?.(8);
        }
      };
      const end = (event: PointerEvent) => {
        if (event.pointerId !== down.pointerId || event.pointerType !== "touch") return;
        reset();
        const dx = event.clientX - down.clientX;
        if (dragging && dx >= threshold && Math.abs(event.clientY - down.clientY) < dx &&
            root.contains(reply) && !window.getSelection()?.toString()) {
          // A swipe bypasses the menu. The practice area has a direct
          // reply button and manages its own sample quote.
          if (onReply) {
            const quote = messageQuote(reply, "");
            if (quote) onReply(quote);
          } else reply.click();
        }
      };
      window.addEventListener("pointermove", move, options);
      window.addEventListener("pointerup", end, options);
      window.addEventListener("pointercancel", reset, options);
      window.addEventListener("pointerdown", reset, { ...options, capture: true });
      window.addEventListener("scroll", reset, options);
      window.addEventListener("blur", reset, options);
    };
    root.addEventListener("pointerdown", start, { passive: true });
    return () => {
      cancel?.();
      root.removeEventListener("pointerdown", start);
    };
  }, [list, onReply]);

  return <span className="swipe-reply" ref={cue} aria-hidden><IconReply /></span>;
}
