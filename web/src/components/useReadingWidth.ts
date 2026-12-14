import { useEffect, type RefObject } from "react";
import { capturePlace, restorePlace } from "../lib/threadPlace";
import { sheetsOpen } from "./Common";

// Keep the visible message at the same distance from the header while
// columns, text size or the desktop window change. At the live end, follow
// the last reply instead. The transcript itself remains the page scroller.
export function useReadingWidth(listRef: RefObject<HTMLElement | null>, loaded: boolean,
  atBottomRef: RefObject<boolean>, scrollToBottom: () => void) {
  useEffect(() => {
    const list = listRef.current;
    if (!list || !loaded) return;
    let frame: number | undefined;
    let gesture: unknown;
    let width = window.innerWidth;
    let timer: number | undefined;
    const capture = () => atBottomRef.current ? "latest" as const : capturePlace(list);
    let place: ReturnType<typeof capture>;
    let resting: ReturnType<typeof capture>;
    // Native resize events arrive after layout. Keep one settled position
    // on desktop, off the scroll path. Ignore a phone keyboard changing
    // height and never measure a transcript locked behind a sheet.
    const remember = () => {
      clearTimeout(timer);
      if (frame !== undefined) return;
      resting = width >= 960 && !sheetsOpen ? capture() : null;
    };
    const settle = () => {
      clearTimeout(timer);
      if (width >= 960) timer = window.setTimeout(remember, 80);
    };
    const scrolling = () => {
      if (frame === undefined && window.innerWidth === width) resting = null;
      settle();
    };
    const apply = () => {
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (sheetsOpen || list !== listRef.current) return;
        if (place === "latest") scrollToBottom();
        else if (place) restorePlace(list, place);
        settle();
      });
    };
    const resized = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      if (width < 960 || sheetsOpen) resting = null;
      if (resting) {
        place = resting;
        apply();
      }
      settle();
    };
    const changing = (event: Event) => {
      if (sheetsOpen || frame !== undefined) return;
      // Keep one measurement throughout a divider drag. Remeasuring after
      // each rounded scroll would accumulate subpixel drift in long threads.
      const drag = event instanceof CustomEvent && event.detail;
      if (!drag || gesture !== drag) {
        gesture = drag;
        place = capture();
      }
      apply();
    };
    const observer = new ResizeObserver(settle);
    observer.observe(list);
    window.addEventListener("resize", resized);
    window.addEventListener("scroll", scrolling, { passive: true });
    window.addEventListener("scrollend", remember);
    window.addEventListener("finalechat:chat-resize", changing);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      window.removeEventListener("resize", resized);
      window.removeEventListener("scroll", scrolling);
      window.removeEventListener("scrollend", remember);
      window.removeEventListener("finalechat:chat-resize", changing);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [listRef, loaded, atBottomRef, scrollToBottom]);
}
