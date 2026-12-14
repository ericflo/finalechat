import { useLayoutEffect, type RefObject } from "react";
import { useChatSize } from "./appearance";

// CSS supplies the minimum and maximum heights. Let the browser measure
// wrapping again on rotation, sidebar changes, or revealing a folded card.
function fit(el: HTMLTextAreaElement) {
  if (!el.clientWidth) return;
  // Measuring at one row briefly shortens the page. Firefox and WebKit
  // can clamp the scroll position before the new height takes effect.
  const top = window.scrollY;
  el.style.height = "auto";
  const border = el.offsetHeight - el.clientHeight;
  const height = el.scrollHeight + border;
  const clamped = window.scrollY < top;
  el.style.height = `${height}px`;
  if (clamped) window.scrollTo({ top, behavior: "instant" });
}

export function useGrowingTextarea(ref: RefObject<HTMLTextAreaElement | null>, value: string) {
  const size = useChatSize();
  useLayoutEffect(() => {
    if (ref.current) fit(ref.current);
  }, [ref, value, size]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width: number | undefined;
    let frame: number;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      if (entry.contentRect.width !== width) {
        width = entry.contentRect.width;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => fit(el));
      }
      // The keyboard or a rotation can shrink the field while the user
      // is appending text. Avoid scrolling away from a mid-draft edit.
      if (document.activeElement === el && el.selectionStart === el.value.length) {
        el.scrollTop = el.scrollHeight;
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ref]);
}
