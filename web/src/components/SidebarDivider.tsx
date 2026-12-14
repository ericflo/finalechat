import { useLayoutEffect, useRef } from "react";

const desktop = { key: "fc.thread-list-width", minimum: 288, maximum: 512, reserved: 632 };
const narrow = { key: "fc.tablet-thread-list-width", minimum: 256, maximum: 336, reserved: 468 };

function savedWidth({ key, minimum, maximum }: typeof desktop) {
  try {
    const n = Number(localStorage.getItem(key));
    if (Number.isInteger(n) && n >= minimum && n <= maximum) return n;
  } catch { /* Automatic width when storage is unavailable. */ }
  return null;
}

// Keep a drag local to the divider. Neither the inbox rows nor the transcript
// need to render on every pointer move. Only commit a preference on release.
export function SidebarDivider({ tablet }: { tablet: boolean }) {
  const sizes = tablet ? narrow : desktop;
  const divider = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const { key, minimum, maximum, reserved } = sizes;
    const handle = divider.current!;
    const nav = handle.parentElement!;
    const layout = nav.parentElement!;
    const reader = layout.querySelector<HTMLElement>(".pinned-reader");
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let preferred = savedWidth(sizes);
    let drag: { id: number; x: number; width: number } | undefined;
    let limit: number;
    let width: number;

    // Let the browser size both columns in one layout. Changing the
    // sidebar width inside ResizeObserver also changes the transcript
    // height, invalidating the very layout we just measured.
    const automatic = tablet ? "34vw" : "min(30vw, 354px)";
    nav.style.maxWidth = `max(${minimum}px, 100% - ${reserved}px - var(--reader-space, 0px))`;
    function apply(value: number | null) {
      const style = value === null ? automatic : Math.min(maximum, Math.max(minimum, Math.round(value))) + "px";
      if (nav.style.width === style && width !== undefined) return;
      if (width !== undefined) {
        window.dispatchEvent(new CustomEvent("finalechat:chat-resize", { detail: drag }));
      }
      nav.style.width = style;
      measure();
    }
    function commit(value: number | null) {
      apply(value === null ? null : Math.min(limit, value));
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
      // Reserve the reading column and the gutter before applying a saved
      // size. Only a deliberate resize changes the saved width.
      const extra = reader?.offsetWidth ? reader.offsetWidth + 40 : 0;
      const style = getComputedStyle(layout);
      const available = layout.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      limit = Math.max(minimum, Math.min(maximum, Math.round(available) - reserved - extra));
      handle.setAttribute("aria-valuemax", String(limit));
      width = nav.offsetWidth;
      handle.setAttribute("aria-valuenow", String(width));
      handle.setAttribute("aria-valuetext", width + " pixels");
    }
    apply(preferred);
    const observer = new ResizeObserver(measure);
    observer.observe(layout);
    if (reader) observer.observe(reader);

    handle.addEventListener("pointerdown", e => {
      if (!e.isPrimary || e.button !== 0 || drag) return;
      e.preventDefault();
      measure();
      handle.setPointerCapture(e.pointerId);
      handle.focus({ preventScroll: true });
      drag = { id: e.pointerId, x: e.clientX, width };
      handle.dataset.resizing = "";
    }, options);
    handle.addEventListener("pointermove", e => {
      if (drag?.id === e.pointerId) apply(drag.width + e.clientX - drag.x);
    }, options);
    // Chromium can treat a fast resize as a fling despite touch-action: none
    // and consume the next tap to stop it. Limit cancellation to the handle.
    handle.addEventListener("touchmove", e => {
      if (drag && e.cancelable) e.preventDefault();
    }, { ...options, passive: false });
    handle.addEventListener("pointerup", e => {
      if (drag?.id !== e.pointerId) return;
      measure();
      apply(drag.width + e.clientX - drag.x);
      if (width !== drag.width) commit(width);
      else apply(preferred);
      drag = undefined;
      handle.removeAttribute("data-resizing");
    }, options);
    handle.addEventListener("lostpointercapture", cancel, options);
    window.addEventListener("blur", cancel, options);
    window.addEventListener("resize", () => { cancel(); measure(); }, options);
    handle.addEventListener("dblclick", () => commit(null), options);
    handle.addEventListener("keydown", e => {
      if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
      // Keyboard input may arrive before ResizeObserver reports a rotation.
      measure();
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
  }, [sizes, tablet]);
  return (
    <div ref={divider} className="sidebar-divider" tabIndex={0} role="separator" aria-orientation="vertical"
      aria-label="Thread list width" aria-valuemin={sizes.minimum} title="Drag to resize · Double-click or press Enter to reset" />
  );
}
