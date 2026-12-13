import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent } from "react";

const center = { x: .5, y: .5 };
const steps = [1, 1.5, 2, 3, 4, 6, 8];
const max = steps[steps.length - 1]!;
const fraction = (n: number) => Math.min(1, Math.max(0, n));

export function useComparisonZoom() {
  const [scale, setScale] = useState(1);
  const zoom = (direction: number) => setScale(old => {
    const i = steps.indexOf(old);
    if (!direction) return 1;
    return steps[i + direction] ?? old;
  });
  return { scale, max, zoom };
}

// x and y are the fraction of each pane's available travel, so the top
// and bottom stay aligned even when screenshots have different heights.
export function useComparisonPan(left: number, right: number, slider: boolean, { scale, zoom }: ReturnType<typeof useComparisonZoom>) {
  const [element, setPane] = useState<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [view, setView] = useState(center);
  const drag = useRef<{ pointer: number; x: number; y: number; start: typeof center } | null>(null);
  // Read the new grid before paint when switching views. ResizeObserver
  // can still report the old viewport during a burst of keyboard input.
  useLayoutEffect(() => {
    const el = element;
    if (!el) return;
    const measure = () => setBox({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [element, slider, left, right, scale]);
  useLayoutEffect(() => {
    drag.current = null;
    if (scale === 1) setView(center);
  }, [scale]);

  const { width, height } = box;
  const travel = (ratio: number) => ({
    x: Math.max(0, Math.min(width, height * ratio) * scale - width),
    y: Math.max(0, Math.min(height, width / ratio) * scale - height),
  });
  const a = travel(left);
  const b = travel(right);
  const move = (start: typeof center, dx: number, dy: number) => {
    const w = Math.max(a.x, b.x);
    const h = Math.max(a.y, b.y);
    setView({
      x: w ? fraction(start.x - dx / w) : .5,
      y: h ? fraction(start.y - dy / h) : .5,
    });
  };
  const key = useEffectEvent((event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (event.key === "=" || event.key === "+") zoom(1);
    else if (event.key === "-") zoom(-1);
    else if (event.key === "0") zoom(0);
    else if (event.shiftKey && scale > 1 && (event.key === "Home" || event.key === "End")) {
      setView({ x: view.x, y: event.key === "Home" ? 0 : 1 });
    } else if (event.shiftKey && scale > 1 && event.key.startsWith("Arrow")) {
      move(view, event.key === "ArrowRight" ? -80 : event.key === "ArrowLeft" ? 80 : 0,
        event.key === "ArrowDown" ? -80 : event.key === "ArrowUp" ? 80 : 0);
    } else return;
    event.preventDefault();
  });
  useEffect(() => {
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return {
    setPane,
    transform(ratio: number) {
      const extent = travel(ratio);
      return `translate(${(.5 - view.x) * extent.x}px, ${(.5 - view.y) * extent.y}px) scale(${scale})`;
    },
    handlers: {
      onPointerDown(event: PointerEvent<HTMLDivElement>) {
        if (scale === 1 || !event.isPrimary || event.button !== 0) return;
        if ((event.target as Element).closest(".compare-drag")) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, start: view };
      },
      onPointerMove(event: PointerEvent<HTMLDivElement>) {
        const active = drag.current;
        if (active?.pointer !== event.pointerId || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        move(active.start, event.clientX - active.x, event.clientY - active.y);
      },
      onLostPointerCapture() { drag.current = null; },
    },
  };
}
