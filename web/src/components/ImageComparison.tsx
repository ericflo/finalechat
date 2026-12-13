import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Attachment } from "../lib/types";
import { IconBack, IconCompare, IconMinus, IconPlus, IconSwap } from "./Icons";
import { useComparisonPan, useComparisonZoom } from "./useComparisonZoom";
import "./image-comparison.css";

type Slot = "A" | "B";
type Props = { items: Attachment[]; index: number; onDone: () => void };

export function ImageComparison({ items, index, onDone }: Props) {
  const [a, setA] = useState(index);
  const [b, setB] = useState(index === items.length - 1 ? index - 1 : index + 1);
  const [slider, setSlider] = useState(() => window.innerWidth < 700);
  // Leave the underlying comparison mode, divider and pan untouched.
  // A tap selects one image. A hold previews it until release.
  const [solo, setSolo] = useState<Slot | null>(null);
  const [held, setHeld] = useState<Slot | null>(null);
  const showing = held ?? solo;
  const toggle = (slot: Slot) => setSolo(old => old === slot ? null : slot);
  const mode = (slider: boolean) => {
    setHeld(null);
    setSolo(null);
    setSlider(slider);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing || e.defaultPrevented) return;
      const slot = e.key.toUpperCase();
      if (slot !== "A" && slot !== "B") return;
      e.preventDefault();
      if (!e.repeat) setHeld(slot);
    };
    const release = (e: KeyboardEvent) => {
      const slot = e.key.toUpperCase();
      if (slot === "A" || slot === "B") setHeld(old => old === slot ? null : old);
    };
    const cancel = () => setHeld(null);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", cancel);
    };
  }, []);
  const magnification = useComparisonZoom();
  const left = items[a]!;
  const right = items[b]!;
  const done = useRef<HTMLButtonElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { done.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    const rail = strip.current;
    if (!rail) return;
    const active = rail.children[b] as HTMLElement;
    const center = () => { rail.scrollLeft = active.offsetLeft - (rail.clientWidth - active.offsetWidth) / 2; };
    center();
    const observer = new ResizeObserver(center);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [b]);

  const labels = { count: items.length, showing, temporary: !!held, onHold: setHeld, onToggle: toggle };
  return (
    <div className="image-comparison">
      <div className="viewer-bar">
        <ImageLabel slot="A" item={left} position={a + 1} {...labels} />
        <button type="button" className="icon-btn" aria-label="Swap images" title="Swap images"
          onClick={() => { setA(b); setB(a); }}><IconSwap /></button>
        <ImageLabel slot="B" item={right} position={b + 1} {...labels} />
        <button ref={done} type="button" className="compare-done" onClick={onDone}>Done</button>
      </div>

      <ComparisonStage left={left} right={right} slider={slider} showing={showing} pinned={!!solo} zoom={magnification} />

      <div className="compare-footer">
        <div className="compare-tools">
          <div className="compare-modes" role="group" aria-label="Comparison view">
            <button type="button" aria-label="Slider" aria-pressed={!showing && slider} onClick={() => mode(true)}><IconCompare /><span>Slider</span></button>
            <button type="button" aria-label="Split view" aria-pressed={!showing && !slider} onClick={() => mode(false)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="2" y="4" width="8" height="16" rx="2" /><rect x="14" y="4" width="8" height="16" rx="2" />
              </svg>
              <span>Split view</span>
            </button>
          </div>
          <div className="compare-zoom" role="group" aria-label="Zoom both images">
            <button type="button" aria-label="Zoom both out" title="Zoom out (−)" aria-disabled={magnification.scale === 1}
              onClick={() => magnification.zoom(-1)}><IconMinus /></button>
            <button type="button" aria-label="Fit both images" title="Fit both images (0)" onClick={() => magnification.zoom(0)}>
              {magnification.scale === 1 ? "Fit" : magnification.scale * 100 + "%"}
            </button>
            <button type="button" aria-label="Zoom both in" title="Zoom in (+)" aria-disabled={magnification.scale === magnification.max}
              onClick={() => magnification.zoom(1)}><IconPlus /></button>
          </div>
        </div>
        {items.length > 2 && (
          <div className="compare-picker" role="group" aria-label="Choose image B">
            <span>Choose B</span>
            <div ref={strip} className="compare-strip">
              {items.map((image, n) => (
                <button key={image.id} type="button" aria-label={n === a ? "Image A, " + image.filename : "Compare with " + image.filename}
                  title={image.filename} disabled={n === a} aria-pressed={n === b} onClick={() => {
                    setB(n);
                    if (solo) setSolo("B");
                  }}>
                  {image.thumb_url ? <img loading="lazy" src={image.thumb_url} alt="" /> : n + 1}
                  {(n === a || n === b) && <span>{n === a ? "A" : "B"}</span>}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ImageLabel({ slot, item, position, count, showing, temporary, onHold, onToggle }: {
  slot: Slot; item: Attachment; position: number; count: number; showing: Slot | null; temporary: boolean;
  onHold: (slot: Slot | null) => void; onToggle: (slot: Slot) => void;
}) {
  const pressed = useRef(0);
  const skipClick = useRef(false);
  const selected = showing === slot;
  return (
    <button type="button" className={slot === "A" ? "compare-label" : "compare-label second"}
      aria-pressed={selected} aria-label={`View image ${slot} alone, ${item.filename}`}
      aria-description="Tap again to show both, or hold for a temporary preview." aria-keyshortcuts={slot}
      title={`${item.filename} · Tap to toggle or hold ${slot} to preview`}
      onContextMenu={e => e.preventDefault()}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return;
        pressed.current = e.timeStamp;
        skipClick.current = false;
        e.currentTarget.setPointerCapture(e.pointerId);
        onHold(slot);
      }}
      onLostPointerCapture={e => { if (e.isPrimary) onHold(null); }}
      onPointerCancel={() => onHold(null)}
      onPointerUp={e => {
        if (!e.isPrimary || e.button !== 0) return;
        const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect();
        skipClick.current = e.timeStamp - pressed.current >= 300 ||
          e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom;
        onHold(null);
      }}
      onClick={e => { if (!e.detail || !skipClick.current) onToggle(slot); }}>
      <span>{slot}</span>
      <span className="compare-filename"><bdi>{item.filename}</bdi>
        <small>{selected ? (temporary ? "Preview" : "Show both") : `${position} of ${count}`}</small>
      </span>
    </button>
  );
}

// The slider covers the fitted screenshots, excluding the empty margins on
// wide screens. A native range handles keyboard and assistive input. The
// divider takes over from the full drag target when panning is enabled.
function ComparisonStage({ left, right, slider, showing, pinned, zoom }: {
  left: Attachment; right: Attachment; slider: boolean; showing: Slot | null; pinned: boolean; zoom: ReturnType<typeof useComparisonZoom>;
}) {
  const [split, setSplit] = useState(50);
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const range = useRef<HTMLInputElement>(null);
  const ratio = (file: Attachment) => ratios[file.id] ?? ((file.width || 1) / (file.height || 1));
  const widest = Math.max(ratio(left), ratio(right));
  const overlay = slider || !!showing;
  const pan = useComparisonPan(ratio(left), ratio(right), overlay, zoom);
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const bounds = e.currentTarget.getBoundingClientRect();
    setSplit(Math.max(0, Math.min(100, Math.round(100 * (e.clientX - bounds.left) / bounds.width))));
  };
  return (
    <div className={zoom.scale === 1 ? "compare-stage" : "compare-stage enlarged"} {...pan.handlers}>
      <div className={overlay ? "compare-overlay" : "compare-pair" + (widest > 1 ? " wide" : "")}
        style={{ maxWidth: overlay ? `${100 * widest * zoom.scale}cqh` : `calc(${200 * widest * zoom.scale}cqh + 12px)` }}>
        {[left, right].map((item, index) => (
          <div key={item.id} ref={index === 0 ? pan.setPane : undefined} className="compare-pane"
            aria-hidden={!!showing && showing !== (index ? "B" : "A")}
            style={slider && !showing ? { clipPath: index ? `inset(0 0 0 ${split}%)` : `inset(0 ${100 - split}% 0 0)` } : undefined}>
            <ComparisonImage file={item} transform={pan.transform(ratio(item))} onRatio={value => setRatios(prev => ({ ...prev, [item.id]: value }))} />
          </div>
        ))}
        {slider && !pinned && (
          <div className="compare-drag" data-covered={showing ? "" : undefined} onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            range.current?.focus({ preventScroll: true });
            drag(event);
          }} onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) drag(event); }}>
            <input ref={range} type="range" min="0" max="100" value={split} onChange={e => setSplit(e.target.valueAsNumber)}
              aria-label="Image divider" aria-valuetext={`${split}% A, ${100 - split}% B`} />
            <span className="compare-line" aria-hidden="true" style={{ left: `clamp(1px, ${split}%, 100% - 1px)` }} />
            <span className="compare-knob" aria-hidden="true" style={{ left: `clamp(24px, ${split}%, 100% - 24px)` }}>
              <IconBack /><IconBack />
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function ComparisonImage({ file, onRatio, transform }: { file: Attachment; transform: string; onRatio: (ratio: number) => void }) {
  const [src, setSrc] = useState(file.display_url || file.url);
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  if (state === "failed") return <span role="status">Couldn’t load {file.filename}</span>;
  return (
    <>
      {state === "loading" && <span className="spinner" />}
      <img src={src} style={{ transform }} alt={file.filename} draggable={false} onLoad={e => {
        onRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight);
        setState("loaded");
      }} onError={() => {
        if (src !== file.url) setSrc(file.url);
        else setState("failed");
      }} />
    </>
  );
}
