import { useLayoutEffect, type RefObject } from "react";

// CSS supplies the minimum and maximum heights. Let the browser measure
// wrapping again on rotation, sidebar changes, or revealing a folded card.
function fit(el: HTMLTextAreaElement) {
  if (!el.clientWidth) return;
  el.style.height = "auto";
  const border = el.offsetHeight - el.clientHeight;
  el.style.height = `${el.scrollHeight + border}px`;
}

export function useGrowingTextarea(ref: RefObject<HTMLTextAreaElement | null>, value: string) {
  useLayoutEffect(() => {
    if (ref.current) fit(ref.current);
  }, [ref, value]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width: number | undefined;
    let frame: number;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || entry.contentRect.width === width) return;
      width = entry.contentRect.width;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fit(el));
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ref]);
}
