import { useLayoutEffect, useRef } from "react";

const key = "fc.thread-list-width";
const minimum = 288;
const maximum = 512;

function savedWidth() {
  try {
    const n = Number(localStorage.getItem(key));
    if (Number.isInteger(n) && n >= minimum && n <= maximum) return n;
  } catch { /* Automatic width when storage is unavailable. */ }
  return null;
}

// Keep a drag local to the divider. Neither the inbox rows nor the transcript
// need to render on every pointer move. Only commit a preference on release.
export function SidebarDivider() {
  const divider = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const handle = divider.current!;
    const nav = handle.parentElement!;
    const layout = nav.parentElement!;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let preferred = savedWidth();
    let drag: { id: number; x: number; width: number } | undefined;
    let limit: number;
    let width: number;

    function apply(value: number | null) {
      const target = value ?? Math.min(354, window.innerWidth * .3);
      const next = Math.min(limit, Math.max(minimum, Math.round(target)));
      if (next === width) return;
      if (width !== undefined) window.dispatchEvent(new CustomEvent("finalechat:chat-resize", { detail: drag }));
      width = next;
      nav.style.width = width + "px";
      handle.setAttribute("aria-valuenow", String(width));
      handle.setAttribute("aria-valuetext", width + " pixels");
    }
    function commit(value: number | null) {
      apply(value);
      preferred = value === null ? null : width;
      try {
        if (preferred === null) localStorage.removeItem(key);
        else localStorage.setItem(key, String(preferred));
      } catch { /* Keep the change for this visit. */ }
    }
    function cancel() {
      if (!drag) return;
      if (handle.hasPointerCapture(drag.id)) handle.releasePointerCapture(drag.id);
      apply(preferred);
      drag = undefined;
      handle.removeAttribute("data-resizing");
    }
    function measure() {
      // Leave 620px for chat plus the gutter. A narrow screen shouldn't
      // overwrite the width chosen on a larger display.
      limit = Math.max(minimum, Math.min(maximum, layout.clientWidth - 632));
      handle.setAttribute("aria-valuemax", String(limit));
      if (!drag) apply(preferred);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(layout);

    handle.addEventListener("pointerdown", e => {
      if (!e.isPrimary || e.button !== 0 || drag) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      handle.focus({ preventScroll: true });
      drag = { id: e.pointerId, x: e.clientX, width };
      handle.dataset.resizing = "";
    }, options);
    handle.addEventListener("pointermove", e => {
      if (drag?.id === e.pointerId) apply(drag.width + e.clientX - drag.x);
    }, options);
    handle.addEventListener("pointerup", e => {
      if (drag?.id !== e.pointerId) return;
      apply(drag.width + e.clientX - drag.x);
      if (width !== drag.width) commit(width);
      drag = undefined;
      handle.removeAttribute("data-resizing");
    }, options);
    handle.addEventListener("lostpointercapture", cancel, options);
    window.addEventListener("blur", cancel, options);
    window.addEventListener("resize", () => { cancel(); measure(); }, options);
    handle.addEventListener("dblclick", () => commit(null), options);
    handle.addEventListener("keydown", e => {
      if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (drag) {
        if (e.key !== "Escape") return;
        cancel();
      } else if (e.key === "ArrowLeft") commit(width - 12);
      else if (e.key === "ArrowRight") commit(width + 12);
      else if (e.key === "Home") commit(minimum);
      else if (e.key === "End") commit(limit);
      else if (e.key === "Enter") commit(null);
      else return;
      e.preventDefault();
      e.stopPropagation();
    }, options);
    return () => {
      controller.abort();
      observer.disconnect();
    };
  }, []);
  return (
    <div ref={divider} className="sidebar-divider" tabIndex={0} role="separator" aria-orientation="vertical"
      aria-label="Thread list width" aria-valuemin={minimum} title="Drag to resize · Double-click or press Enter to reset" />
  );
}
