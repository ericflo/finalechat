import { useEffect, useRef, type RefObject } from "react";
import { listenForDrag, dragOrigin } from "../lib/drag";
import { messageQuote } from "../lib/messageQuote";
import { IconReply } from "./Icons";
import "./swipe-reply.css";

const threshold = 64;

/** One gesture handler for the whole transcript, including older pages.
 * Let the browser own scroll, text selection, pinch and edge navigation. */
export function SwipeReply({ list, onReply }: { list: RefObject<HTMLDivElement | null>; onReply?: (quote: string, messageId: string) => void }) {
  const cue = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = list.current;
    const icon = cue.current;
    if (!root || !icon) return;

    let cancel: (() => void) | undefined;
    // A touch can still produce a click when a drag ends near its origin.
    // Keep a reversed pull from opening the report. A new tap or a
    // keyboard activation must still work immediately.
    let dragged: HTMLElement | null = null;
    const click = (event: MouseEvent) => {
      if (event.detail && event.target instanceof Node && dragged?.contains(event.target)) {
        event.preventDefault();
        event.stopPropagation();
      }
      dragged = null;
    };
    const start = (down: PointerEvent) => {
      dragged = null;
      if (down.pointerType !== "touch" || !down.isPrimary || down.clientX < 24 || down.clientX > innerWidth - 24) return;
      const target = dragOrigin(down);
      if (!target || window.getSelection()?.toString()) return;
      const toggle = target.closest<HTMLElement>(".report-toggle[data-quote]");
      if (!toggle && (!target.closest(".msg.agent .body") ||
          target.closest("a, button, img, input, pre, table, .code-block, .table-block"))) return;
      const bubble = target.closest<HTMLElement>(".bubble, .report-content, .report-card");
      const reply = bubble?.closest(".msg")?.querySelector<HTMLButtonElement>("button[data-reply]");
      if (!bubble || !reply) return;

      let dragging = false;
      let room = 0;
      let buzzed = false;
      // After a quick reversal Chromium can treat the next tap as a
      // request to stop a fling. Claim only a confirmed horizontal drag.
      const claim = (event: TouchEvent) => {
        if (event.cancelable && event.touches.length === 1) event.preventDefault();
      };
      const reset = () => {
        stop();
        cancel = undefined;
        toggle?.removeEventListener("touchmove", claim);
        bubble.classList.remove("reply-dragging");
        bubble.style.removeProperty("--reply-offset");
        icon.classList.remove("dragging", "ready");
      };
      cancel = reset;
      const move = (event: PointerEvent) => {
        const dx = down.clientX - event.clientX;
        const dy = Math.abs(event.clientY - down.clientY);
        if (!dragging) {
          if (Math.max(Math.abs(dx), dy) < 10) return;
          if (dx < dy * 1.5 || event.timeStamp - down.timeStamp > 400 || window.getSelection()?.toString()) return reset();
          dragging = true;
          dragged = toggle;
          toggle?.addEventListener("touchmove", claim, { passive: false });
          const rect = bubble.getBoundingClientRect();
          // Agent text is already near the left edge. Use the space
          // before its first glyph, and reveal the cue over the actions.
          const content = toggle?.querySelector(".report-line") ?? bubble.querySelector(".body") ?? bubble;
          const edge = bubble.closest(".report-card")?.getBoundingClientRect().left ?? 0;
          room = Math.max(0, content.getBoundingClientRect().left - edge - 3);
          bubble.classList.add("reply-dragging");
          icon.style.left = Math.min(innerWidth - 36, rect.right + 10) + "px";
          icon.style.top = Math.max(rect.top + 18, Math.min(down.clientY, rect.bottom - 18)) + "px";
          icon.classList.add("dragging");
        }
        if (dx < 0 || dy > Math.max(36, dx)) return reset();
        const progress = Math.min(dx / threshold, 1);
        // Resist further travel after the cue lights up. On a narrow
        // phone keep even the widest bubble within the viewport.
        const offset = progress * Math.min(room, 46) + Math.min(10, Math.max(0, dx - threshold) / 5);
        bubble.style.setProperty("--reply-offset", -Math.min(room, offset) + "px");
        icon.style.setProperty("--progress", String(progress));
        icon.classList.toggle("ready", dx >= threshold);
        if (!buzzed && dx >= threshold) {
          buzzed = true;
          navigator.vibrate?.(8);
        }
      };
      const end = (event: PointerEvent) => {
        reset();
        const dx = down.clientX - event.clientX;
        if (dragging && dx >= threshold && Math.abs(event.clientY - down.clientY) < dx &&
            root.contains(reply) && !window.getSelection()?.toString()) {
          // A swipe bypasses the menu. The practice area has a direct
          // reply button and manages its own sample quote.
          if (onReply) {
            const quote = messageQuote(reply, toggle?.dataset.quote ?? "");
            if (quote && reply.dataset.reply) onReply(quote, reply.dataset.reply);
          } else reply.click();
        }
      };
      const stop = listenForDrag(down, move, end, reset);
    };
    root.addEventListener("pointerdown", start, { passive: true });
    root.addEventListener("click", click, true);
    return () => {
      cancel?.();
      root.removeEventListener("pointerdown", start);
      root.removeEventListener("click", click, true);
    };
  }, [list, onReply]);

  return <span className="swipe-reply" ref={cue} aria-hidden><IconReply /></span>;
}
