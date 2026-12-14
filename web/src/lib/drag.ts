// Touch browsers can retarget a tap in a narrow gap to a nearby
// highlighted message. Back and Reply must agree on the actual surface.
export function dragOrigin(event: PointerEvent) {
  if (event.isTrusted) return document.elementFromPoint(event.clientX, event.clientY);
  return event.target instanceof Element ? event.target : null;
}

// Positions are CSS pixels along one axis, times are pointer event timestamps.
export function trackDrag(start: number, startTime: number) {
  let last = start;
  let time = startTime;
  let velocity = 0;
  return {
    move(position: number, at: number) {
      const dt = at - time;
      if (dt <= 0) return;
      const speed = (position - last) / dt;
      velocity = dt > 80 ? speed : .65 * speed + .35 * velocity;
      last = position;
      time = at;
    },
    release(position: number, at: number, threshold: number) {
      // A pause kills momentum. Turning around just before release
      // cancels even if the finger previously crossed the threshold.
      const speed = at - time < 80 ? velocity : 0;
      const travel = position - start;
      const commit = speed > -.45 && travel >= 48 && (travel >= threshold || speed > .65);
      return { speed, commit };
    },
  };
}

export function settleTiming(remaining: number, speed: number) {
  const momentum = Math.max(0, Math.sign(remaining) * speed);
  const duration = Math.max(160, Math.min(310, 165 + Math.abs(remaining) / 2 - momentum * 48));
  const easing = momentum > .5 ? "cubic-bezier(.18,.72,.3,1)" : "cubic-bezier(.24,.4,.24,1)";
  return { duration, easing, fill: "forwards" } as const;
}

// Track a single pointer even when it leaves the original element. Stop
// listening before the release animation so a second touch, page scroll
// or navigation cannot trigger a second outcome.
export function listenForDrag(
  down: Pick<PointerEvent, "pointerId" | "pointerType">,
  move: (e: PointerEvent) => void,
  end: (e: PointerEvent) => void,
  cancel: () => void,
  { allowScroll = false }: { allowScroll?: boolean } = {},
) {
  const controller = new AbortController();
  const options = { passive: true, signal: controller.signal };
  const stop = () => controller.abort();
  const matches = (e: PointerEvent) => e.pointerId === down.pointerId && e.pointerType === down.pointerType;
  window.addEventListener("pointermove", e => { if (matches(e)) move(e); }, options);
  window.addEventListener("pointerup", e => {
    if (!matches(e)) return;
    stop();
    end(e);
  }, options);
  window.addEventListener("pointercancel", cancel, options);
  window.addEventListener("pointerdown", cancel, { ...options, capture: true });
  window.addEventListener("blur", cancel, options);
  window.addEventListener("resize", cancel, options);
  if (!allowScroll) {
    // An earlier scrollIntoView can deliver its scroll event after the
    // next touch starts. Only motion since pointerdown cancels this drag.
    const { scrollX, scrollY } = window;
    window.addEventListener("scroll", () => {
      if (window.scrollX !== scrollX || window.scrollY !== scrollY) cancel();
    }, options);
  }
  return stop;
}
