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
