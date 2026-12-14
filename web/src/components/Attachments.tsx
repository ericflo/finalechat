import { memo, useCallback, useId, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PendingUpload } from "../lib/uploads";
import type { ImagePoint } from "../lib/messageQuote";
import type { Attachment } from "../lib/types";
import { canPreviewText, TextPreviewButton } from "./TextPreview";
import { ScreenshotReader } from "./ScreenshotReader";
import { ImageComparison } from "./ImageComparison";
import { ImageReply } from "./ImageReply";
import { FilePeek } from "./FilePeek";
import { onMessageRemoved } from "../lib/store";
import { IconBack, IconBook, IconClose, IconCompare, IconDownload, IconFile, IconRefresh, IconMinus, IconPlus, IconReply } from "./Icons";

export function humanSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** What the viewer shows for an image: its compressed display copy when it
 * has one. The original stays behind `url`, for the download button. */
const viewSrc = (a: Attachment) => a.display_url ?? a.url;

// Images fetched ahead of need. Holding the elements keeps each request
// alive and its bytes in memory; the service worker stores them as well.
const warmed = new Map<string, HTMLImageElement>();

/** Starts loading an image's viewer copy before it is asked for. Only the
 * viewer does this: a press on a thumbnail is as often the start of a scroll
 * as a tap, and would spend data on images nobody opens. */
function warm(a: Attachment | undefined) {
  if (!a) return;
  const src = viewSrc(a);
  if (src.startsWith("blob:") || warmed.has(src)) return;
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  warmed.set(src, img);
  if (warmed.size > 12) warmed.delete(warmed.keys().next().value as string);
}

/** Use the shape of the actual thumbnail. Very long screenshots and
 * panoramas have a cropped thumbnail of their start on the server. */
function thumbnailShape(a: Attachment) {
  const ratio = (a.thumb_width || a.width || 4) / (a.thumb_height || a.height || 3);
  return between(ratio, 2 / 5, 3);
}

// At a common height, row width is proportional to the sum of the aspect
// ratios. Break near equal widths without changing the viewer or tab order.
function imageRows(images: Attachment[]) {
  const tiles = images.map((image, index) => ({ image, index, shape: thumbnailShape(image) }));
  const rows = [];
  let total = tiles.reduce((sum, tile) => sum + tile.shape, 0);
  const perRow = total <= images.length * 0.8 ? 4 : 3;
  for (let left = Math.ceil(tiles.length / perRow); left > 0; left--) {
    const min = Math.max(tiles.length - 4 * (left - 1), 2);
    const max = Math.min(4, tiles.length - 2 * (left - 1));
    const target = total / left;
    let width = 0;
    let n = 0;
    while (n < max) {
      const next = width + tiles[n]!.shape;
      if (n >= min && Math.abs(next - target) >= Math.abs(width - target)) break;
      width = next;
      n++;
    }
    rows.push({ tiles: tiles.splice(0, n), width });
    total -= width;
  }
  return rows;
}

/** Renders a message's attachments: an image grid plus file chips. */
export function AttachmentList({ items, onOpen }: { items: Attachment[]; onOpen: (images: Attachment[], index: number) => void }) {
  const grid = useRef<HTMLDivElement>(null);
  const images = useMemo(() => items.filter((a) => a.kind === "image"), [items]);
  const files = items.filter((a) => a.kind !== "image");
  const rows = imageRows(images);
  const portrait = images.length === 1 && rows[0]!.width < 0.8 ? images[0] : null;
  const maxHeight = portrait ? 224 : images.length === 1 ? 280 : rows.length === 1 ? 236 : 158;
  return (
    <>
      {images.length > 0 && (
        <div ref={grid} className={`att-grid${images.length === 1 ? " single" : ""}${portrait ? " portrait" : ""}`}>
          {rows.map(({ tiles, width }) => (
            <div key={tiles[0]!.image.id} className="att-row"
              style={{ width: `calc(${width} * var(--attachment-height, ${maxHeight}px))`, aspectRatio: width }}>
              {tiles.map(({ image: a, index, shape }) => (
                <button
                  key={a.id}
                  type="button"
                  className="att-image"
                  data-peek={index}
                  style={{ flexGrow: shape / width }}
                  onClick={() => onOpen(images, index)}
                  aria-label={`Open ${a.filename}`}
                  title={a.filename}
                >
                  <img src={a.thumb_url ?? a.url} alt={a.filename} loading="lazy" decoding="async" />
                </button>
              ))}
            </div>
          ))}
          {portrait && (
            <div className="att-description">
              <bdi title={portrait.filename}>{portrait.filename}</bdi>
              {!!portrait.width && !!portrait.height && <span>{portrait.width} × {portrait.height}</span>}
              <span>{humanSize(portrait.size)}</span>
              <a href={portrait.url} download={portrait.filename} aria-label={`Download ${portrait.filename}`}>
                <IconDownload aria-hidden />Download
              </a>
            </div>
          )}
        </div>
      )}
      {images.length > 0 && <FilePeek gallery={grid} images={images} />}
      {files.map((a) => canPreviewText(a) ? (
        <div className="att-file previewable" key={a.id}>
          <TextPreviewButton file={a}>
            <IconFile aria-hidden />
            <span><bdi className="att-name">{a.filename}</bdi><span className="att-meta">Preview · {humanSize(a.size)}</span></span>
          </TextPreviewButton>
          <a href={a.url} target="_blank" rel="noopener" aria-label={`Download ${a.filename}`} download={a.filename}><IconDownload /></a>
        </div>
      ) : (
        <a key={a.id} className="att-file" href={a.url} target="_blank" rel="noopener" download={a.filename}>
          <IconFile />
          <span className="att-name">{a.filename}</span>
          <span className="att-meta">{humanSize(a.size)}</span>
          <IconDownload className="att-dl" />
        </a>
      ))}
    </>
  );
}

interface View {
  scale: number;
  x: number;
  y: number;
}

const atRest: View = { scale: 1, x: 0, y: 0 };

/** Space between neighbouring images in the strip, in pixels. */
const slideGap = 16;

/** How much of a pull past the first or last image the strip gives to. */
const edgeGive = 0.3;

const between = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The transition that brings the strip to rest `dist` pixels away, let go
 * of at `speed` px/ms towards it. The curve leaves at the speed the finger
 * had, so the hand-off has no jolt: a flick coasts in and slows, a strip
 * let go of at a standstill eases away and settles. */
function glideTo(dist: number, speed: number): string {
  if (dist < 1) return "";
  const ms = Math.round(speed > 0.1 ? between((2.5 * dist) / speed, 180, 360) : between(160 + dist * 0.45, 180, 360));
  // A cubic-bezier (x1, y1, …) sets off at y1/x1 times its average speed.
  const y1 = between((0.2 * speed * ms) / dist, 0, 1);
  return `transform ${ms}ms cubic-bezier(0.2, ${y1.toFixed(3)}, 0.3, 1)`;
}

/** One image in the viewer's strip, at position `at`. The current one and
 * its neighbours are all mounted, so a neighbour has loaded and decoded by
 * the time it is pulled into view. Until an image arrives its thumbnail
 * (already on screen in the thread) stands in at the same size. `load` holds
 * a neighbour back until the image on screen has arrived, so fetching ahead
 * never slows the one being looked at; once started, a load is not
 * withdrawn. Memoised: dragging the strip moves it without re-rendering the
 * images on it. */
const Slide = memo(function Slide({ item, point, at, current, load, view, moving, onSettled }: { item: Attachment; point?: ImagePoint; at: number; current: boolean; load: boolean; view: View; moving: boolean; onSettled: (id: string) => void }) {
  const [src, setSrc] = useState(() => viewSrc(item));
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  const [started, setStarted] = useState(load);
  if (load && !started) setStarted(true);
  const ref = useRef<HTMLImageElement>(null);
  // Keep a linked point anchored through zoom, pan and rotation. Transform
  // the center with the photo while keeping the ring a constant size.
  const [size, setSize] = useState<DOMRectReadOnly>();
  useLayoutEffect(() => {
    if (!point || state !== "loaded" || !ref.current) return;
    const observer = new ResizeObserver(([entry]) => setSize(entry?.contentRect));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [point, state]);
  const done = () => {
    setState("loaded");
    onSettled(item.id);
    // Decode now, so that showing it later is a paint and not a decode.
    void ref.current?.decode?.().catch(() => {});
  };
  useEffect(() => {
    // An image already in memory can finish before the handler is attached.
    if (ref.current?.complete && ref.current.naturalWidth > 0) done();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, started]);
  const style = {
    transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
    transformOrigin: "center",
    transition: moving ? "none" : "transform 0.15s var(--ease)",
  };
  const w = item.display_width || item.width;
  const h = item.display_height || item.height;
  return (
    <div className="viewer-slide" style={{ transform: `translateX(calc(${at} * (100% + ${slideGap}px)))` }} aria-hidden={!current}>
      {state === "loading" && item.thumb_url && w && h ? <img className="viewer-thumb" src={item.thumb_url} width={w} height={h} alt="" draggable={false} style={style} /> : null}
      {state === "failed" ? (
        <span className="viewer-failed">Could not load this image.</span>
      ) : (
        <img
          ref={ref}
          src={started ? src : undefined}
          alt={item.filename}
          draggable={false}
          onLoad={done}
          // The display copy can be missing; the original always exists.
          onError={() => {
            if (src !== item.url) return setSrc(item.url);
            setState("failed");
            onSettled(item.id);
          }}
          style={{ ...style, opacity: state === "loaded" ? 1 : 0 }}
        />
      )}
      {point && size && state === "loaded" && !!item.width && !!item.height && (
        <span aria-hidden style={{ ...style, position: "relative", pointerEvents: "none", width: size.width, height: size.height }}>
          <span className="image-marker" style={{
            left: `${(point.x + .5) / item.width * 100}%`, top: `${(point.y + .5) / item.height * 100}%`,
            transform: `scale(${1 / view.scale})`, transition: style.transition,
          }} />
        </span>
      )}
      {current && state === "loading" && (
        <span className="viewer-loading">
          <span className="spinner" />
        </span>
      )}
    </div>
  );
});

interface Gesture {
  start: View;
  dist: number;
  cx: number;
  cy: number;
  moved: boolean;
  /** At rest one finger does one of two things, and whichever way it sets
   * off is the way it stays: sideways drags the strip, down pulls the image
   * away to close. */
  axis: "x" | "y" | null;
  /** Where the strip was when it was touched; not zero if it was caught
   * while still gliding from the last swipe. */
  base: number;
  /** Sideways speed in px/ms, and the sample it was last measured from. */
  vx: number;
  px: number;
  pt: number;
}

/** Full-screen image viewer. The images of a message sit side by side in a
 * strip: a sideways drag pulls the next one in under the finger, and on
 * release the strip glides to whichever image it should rest on. Pinch,
 * double-tap and wheel zoom, drag to pan, and a swipe down to dismiss.
 * Terminal screenshots need the zoom. */
export function ImageViewer({ items, index, point, onClose, onReply, draft }: {
  draft?: boolean;
  items: Attachment[]; index: number; point?: ImagePoint; onClose: () => void; onReply?: (line: string) => void;
}) {
  const [i, setI] = useState(Math.min(index, items.length - 1));
  const item = items[i] as Attachment;
  const [panel, setPanel] = useState<"compare" | "read" | "reply" | null>(null);
  const replying = panel === "reply";
  const hideViewer = !!panel && !replying;
  const reply = useRef<HTMLButtonElement>(null);
  const compare = useRef<HTMLButtonElement>(null);
  const read = useRef<HTMLButtonElement>(null);
  const tall = !!item.height && !!item.width && item.height >= item.width * 1.6;
  const finishPanel = () => {
    const trigger = panel === "read" ? read : replying ? reply : compare;
    setPanel(null);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  // Both the gallery and individual messages open a snapshot of the images.
  // Close it on deletion so no slide or comparison can resurface the file.
  useEffect(() => onMessageRemoved((thread, message) => {
    if (items.some(file => file.thread_id === thread && file.message_id === message)) onClose();
  }), [items, onClose]);
  // The images mounted, first to last: the current one and its neighbours,
  // and for as long as the strip is still moving, any that a quick run of
  // swipes has left on their way out of view.
  const [span, setSpan] = useState<readonly [number, number]>(() => [i - 1, i + 1]);
  const tidy = () => setSpan((s) => (s[0] === i - 1 && s[1] === i + 1 ? s : [i - 1, i + 1]));
  // Which way the last step went: the image after the next in that direction
  // is fetched ahead.
  const [from, setFrom] = useState(0);
  // How far the strip is dragged from where image i rests, and the
  // transition that last sent it gliding ("" for the stylesheet's own).
  const [drag, setDrag] = useState(0);
  const [glide, setGlide] = useState("");
  // Images that have arrived (or given up).
  const [settled, setSettled] = useState<ReadonlySet<string>>(() => new Set());
  const onSettled = useCallback((id: string) => setSettled((s) => (s.has(id) ? s : new Set(s).add(id))), []);
  const [view, setView] = useState<View>(atRest);
  const lastTap = useRef(0);
  const go = (delta: number) => {
    const next = i + delta;
    if (next < 0 || next >= items.length || next === i) return;
    lastTap.current = 0;
    setI(next);
    setFrom(delta);
    setView(atRest);
    // Jumping through the thumbnails should neither animate through nor
    // fetch all the intervening full-size images.
    if (Math.abs(delta) > 1) {
      setGlide("none");
      setSpan([next - 1, next + 1]);
    } else {
      setSpan(([lo, hi]) => [Math.min(lo, next - 1), Math.max(hi, next + 1)]);
    }
  };
  // Fetching ahead goes in order of need: the image on screen, then its
  // neighbours (mounted below), then one further along the way being swiped.
  const here = settled.has(item.id);
  const ahead = from < 0 ? -1 : 1;
  const neighbour = items[i + ahead];
  const further = here && (!neighbour || settled.has(neighbour.id)) ? items[i + 2 * ahead] : undefined;
  useEffect(() => warm(further), [further]);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture | null>(null);

  /** The distance from one image's resting place to the next. */
  const stride = () => (bodyRef.current?.clientWidth ?? 0) + slideGap;
  /** How far the strip is from rest right now, as drawn: not zero while it
   * is still gliding from the last swipe. */
  const strayed = () => {
    const el = trackRef.current;
    if (!el) return 0;
    const off = new DOMMatrixReadOnly(getComputedStyle(el).transform).m41 + i * stride();
    return Math.abs(off) < 1 ? 0 : off;
  };
  // Past the first or last image the strip gives a little and no more.
  const pastEnd = (x: number) => (x > 0 && i === 0) || (x < 0 && i === items.length - 1);
  const pull = (x: number) => (pastEnd(x) ? x * edgeGive : x);

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    // Chromium can treat the next tap (including Close) as a request to
    // stop a fling. Leave scrolling in the reader and thumbnail strip native.
    const claimDrag = (event: TouchEvent) => {
      if (event.cancelable && event.touches.length === 1 && event.target instanceof Element &&
          event.target.closest(".viewer-body, .viewer-title, .compare-drag, .compare-stage.enlarged")) {
        event.preventDefault();
      }
    };
    dialog.addEventListener("touchmove", claimDrag, { passive: false });
    return () => {
      dialog.removeEventListener("touchmove", claimDrag);
      dialog.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  // A thread gallery can contain many more than one message's eight images.
  useLayoutEffect(() => {
    const picker = pickerRef.current;
    const active = picker?.children[i] as HTMLElement | undefined;
    if (picker && active && picker.scrollWidth > picker.clientWidth) {
      picker.scrollLeft = active.offsetLeft - (picker.clientWidth - active.offsetWidth) / 2;
    }
  }, [i, panel]);

  /** How image `item` sits in the viewer: `fill` is the zoom at which it is
   * as wide as the viewer (more than 1 only for an image much taller than
   * the screen, such as a long screenshot), and `most` how far it zooms: 5×,
   * or for a long or wide image far enough to fill the viewer and as much
   * again, though never past twice its own pixels. */
  const zoomRange = () => {
    const el = bodyRef.current;
    const iw = item.display_width || item.width || 0;
    const ih = item.display_height || item.height || 0;
    const w = el?.clientWidth ?? 0;
    const h = el?.clientHeight ?? 0;
    if (!w || !h || !iw || !ih) return { fill: 1, most: 5, width: w, height: h };
    const fit = Math.min(1, w / iw, h / ih);
    const fill = w / (iw * fit);
    const cover = Math.max(fill, h / (ih * fit));
    return { fill: Math.min(fill, 1 / fit), most: Math.max(5, Math.min(2 * cover, 2 / fit)), width: iw * fit, height: ih * fit };
  };

  const clamp = (v: View): View => {
    const { most, width, height } = zoomRange();
    const scale = between(v.scale, 1, most);
    if (scale === 1) return atRest;
    // Bound the pan by the fitted image, not by the slide. A portrait image
    // on a wide desktop can stay narrower than the screen even when enlarged.
    const maxX = Math.max(0, (width * scale - (bodyRef.current?.clientWidth ?? 0)) / 2);
    const maxY = Math.max(0, (height * scale - (bodyRef.current?.clientHeight ?? 0)) / 2);
    return { scale, x: between(v.x, -maxX, maxX), y: between(v.y, -maxY, maxY) };
  };

  const zoomAt = (factor: number, cx: number, cy: number, base: View = view) => {
    const el = bodyRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    // Zoom about the pointer: keep the point under the finger fixed.
    const px = cx - rect.left - rect.width / 2;
    const py = cy - rect.top - rect.height / 2;
    const next = clamp({ scale: base.scale * factor, x: base.x, y: base.y });
    const ratio = next.scale / base.scale;
    setView(clamp({ scale: next.scale, x: px - (px - base.x) * ratio, y: py - (py - base.y) * ratio }));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = Array.from(pointers.current.values());
    if (pts.length === 2) {
      const [a, b] = pts as [{ x: number; y: number }, { x: number; y: number }];
      gesture.current = { start: view, dist: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, moved: true, axis: null, base: 0, vx: 0, px: 0, pt: 0 };
      setDrag(0); // a second finger turns a drag into a pinch
    } else if (pts.length === 1) {
      // A touch while the strip is still gliding catches it where it is.
      let base = strayed();
      if (!base) tidy();
      if (view.scale > 1) base = 0;
      else if (pastEnd(base)) base /= edgeGive;
      gesture.current = { start: view, dist: 0, cx: e.clientX, cy: e.clientY, moved: false, axis: base ? "x" : null, base, vx: 0, px: e.clientX, pt: e.timeStamp };
      if (base) setDrag(pull(base));
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = Array.from(pointers.current.values());
    const g = gesture.current;
    if (pts.length >= 2) {
      const [a, b] = pts as [{ x: number; y: number }, { x: number; y: number }];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (g.dist > 0) zoomAt(dist / g.dist, (a.x + b.x) / 2, (a.y + b.y) / 2, g.start);
      g.moved = true;
      return;
    }
    let dx = e.clientX - g.cx;
    let dy = e.clientY - g.cy;
    if (Math.abs(dx) + Math.abs(dy) > 6) g.moved = true;
    if (g.start.scale > 1) {
      setView(clamp({ scale: g.start.scale, x: g.start.x + dx, y: g.start.y + dy }));
      return;
    }
    if (!g.axis && Math.abs(dx) + Math.abs(dy) > 10) {
      g.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      // Measure from here, so nothing jumps by the distance it took to tell.
      g.cx = e.clientX;
      g.cy = e.clientY;
      dx = dy = 0;
    }
    if (g.axis === "x") {
      const dt = e.timeStamp - g.pt;
      if (dt > 0) g.vx = 0.7 * ((e.clientX - g.px) / dt) + 0.3 * g.vx;
      g.px = e.clientX;
      g.pt = e.timeStamp;
      // One image either way is as far as there is anything to show.
      setDrag(pull(between(g.base + dx, -stride(), stride())));
    } else if (g.axis === "y" && dy > 0) setView({ scale: 1, x: 0, y: dy * 0.6 });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (pointers.current.size > 0) {
      // One finger left: continue as a pan from here.
      const rest = Array.from(pointers.current.values())[0] as { x: number; y: number };
      gesture.current = { start: view, dist: 0, cx: rest.x, cy: rest.y, moved: true, axis: null, base: 0, vx: 0, px: rest.x, pt: e.timeStamp };
      return;
    }
    gesture.current = null;
    if (g.axis === "x") {
      // Let go of the strip and it glides to rest, `step` images on from i.
      // A touch the system took away says nothing of where it ended: the
      // strip settles from where it was last seen.
      const taken = e.type === "pointercancel";
      const dx = (taken ? g.px : e.clientX) - g.cx;
      const total = between(g.base + dx, -stride(), stride());
      const shown = pull(total);
      // A finger that stopped before lifting did not flick.
      const v = taken || e.timeStamp - g.pt > 100 ? 0 : g.vx;
      const at = -total / stride(); // where the strip is, in images from i
      let step = 0; // untouched but for the catch, it carries on to i
      if (g.moved) {
        // Let go at a standstill, it settles on the image nearer the middle.
        if (Math.abs(v) <= 0.3) step = Math.round(at);
        // A flick goes one on from i that way, wherever the strip had got
        // to: a second flick before the first has landed is not lost.
        else if (Math.sign(dx) === Math.sign(v)) step = v < 0 ? 1 : -1;
        // Dragged one way and flicked back the other: the move is off.
        else step = v < 0 ? Math.ceil(at) : Math.floor(at);
      }
      if (!items[i + step]) step = 0;
      const rest = -step * stride();
      const speed = Math.max(0, v * Math.sign(rest - shown)) * (shown === total ? 1 : edgeGive);
      setGlide(glideTo(Math.abs(rest - shown), speed));
      setDrag(0);
      if (step) go(step);
      return;
    }
    if (e.type === "pointercancel") {
      if (view.scale === 1) setView(atRest);
      return;
    }
    if (g.start.scale === 1 && view.y > 90) {
      onClose();
      return;
    }
    if (g.start.scale === 1 && view.scale === 1) setView(atRest);
    if (!g.moved) {
      // Single tap on the backdrop (outside the image) dismisses the viewer.
      const t = e.target as HTMLElement | null;
      if (t && t.tagName !== "IMG" && !t.closest?.("img")) {
        onClose();
        return;
      }
      const now = Date.now();
      if (now - lastTap.current < 320) {
        // Double tap: zoom in around the tap, or back out. A long screenshot
        // goes to the width of the screen, where it can be read.
        if (view.scale > 1) setView({ scale: 1, x: 0, y: 0 });
        else zoomAt(Math.max(2.5, zoomRange().fill), e.clientX, e.clientY);
        lastTap.current = 0;
      } else {
        lastTap.current = now;
      }
    }
  };

  const zoom = (factor: number) => {
    // When opening a marked image, the buttons and keyboard have a
    // natural focus. Wheel, pinch and double tap still use the pointer.
    if (point && i === index && item.width && item.height) {
      const { width, height, most } = zoomRange();
      const scale = between(view.scale * factor, 1, most);
      setView(clamp({
        scale,
        x: (.5 - (point.x + .5) / item.width) * width * scale,
        y: (.5 - (point.y + .5) / item.height) * height * scale,
      }));
      return;
    }
    const rect = bodyRef.current?.getBoundingClientRect();
    if (rect) zoomAt(factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
  };
  const jump = (next: number) => {
    setGlide("");
    go(next - i);
  };

  const onWheel = useEffectEvent((event: WheelEvent) => {
    if (!event.deltaY || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    zoomAt(event.deltaY < 0 ? 1.15 : 1 / 1.15, event.clientX, event.clientY);
  });
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (panel || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    // Keep plain left/right for paging, even while zoomed. Shift and the
    // arrow keys pan a magnified screenshot without needing a pointer.
    if (event.shiftKey && view.scale > 1 && event.key.startsWith("Arrow")) {
      event.preventDefault();
      const dx = event.key === "ArrowLeft" ? 80 : event.key === "ArrowRight" ? -80 : 0;
      const dy = event.key === "ArrowUp" ? 80 : event.key === "ArrowDown" ? -80 : 0;
      setView(clamp({ ...view, x: view.x + dx, y: view.y + dy }));
      return;
    }
    switch (event.key) {
      case "ArrowLeft": jump(i - 1); break;
      case "ArrowRight": jump(i + 1); break;
      case "Home": jump(0); break;
      case "End": jump(items.length - 1); break;
      case "+":
      case "=": zoom(1.5); break;
      case "-": zoom(1 / 1.5); break;
      case "0": setView(atRest); break;
      default: return;
    }
    event.preventDefault();
  });
  const onResize = useEffectEvent(() => {
    if (!hideViewer && view.scale > 1) setView(clamp(view));
  });
  useEffect(() => {
    const body = bodyRef.current!;
    const resize = new ResizeObserver(onResize);
    resize.observe(body);
    body.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      body.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      resize.disconnect();
    };
  }, []);

  const description = replying ? "Select a point or quote the entire image. Escape returns to the viewer."
    : panel === "read" ? "Scroll through the screenshot. Escape returns to the viewer."
    : panel === "compare" ? "Compare images. Escape returns to the viewer."
    : "Arrow keys change image. Plus and minus zoom, Shift and arrow keys pan, and zero fits the image.";
  return (
    <dialog ref={dialogRef} className="viewer" aria-label="Image viewer" aria-description={description} onCancel={(e) => {
      e.preventDefault();
      if (panel) finishPanel();
      else onClose();
    }}>
      {panel === "compare" && <ImageComparison items={items} index={i} onDone={finishPanel} />}
      {panel === "read" && <ScreenshotReader draft={draft} item={item} onDone={finishPanel} />}
      <div className="viewer-bar" hidden={hideViewer} inert={replying}>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" title="Close (Esc)">
          <IconClose />
        </button>
        <div className="viewer-title" aria-live="polite" aria-atomic="true">
          <div title={item.filename}>{item.filename}</div>
          <div className="att-meta">
            {item.width && item.height ? <>{item.width} × {item.height}<span className="viewer-size"> · {humanSize(item.size)}</span></> : humanSize(item.size)}
          </div>
        </div>
        {tall && (
          <button ref={read} type="button" className="icon-btn viewer-read" onClick={() => setPanel("read")}
            aria-label="Read screenshot" title="Read screenshot from the top">
            <IconBook aria-hidden /><span>Read</span>
          </button>
        )}
        {items.length > 1 && (
          <button ref={compare} type="button" className="icon-btn viewer-compare" onClick={() => setPanel("compare")}
            aria-label="Compare images" title="Compare images">
            <IconCompare /><span>Compare</span>
          </button>
        )}
        {!draft && <a className="icon-btn" href={item.url} download={item.filename} target="_blank" rel="noopener" aria-label="Download" title="Download original">
          <IconDownload />
        </a>}
      </div>
      <div ref={bodyRef} hidden={hideViewer} inert={replying} className={`viewer-body${view.scale > 1 ? " zoomed" : ""}`} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <div
          ref={trackRef}
          className="viewer-track"
          style={{ transform: `translateX(calc(${-i} * (100% + ${slideGap}px) + ${drag}px))`, transition: gesture.current ? "none" : glide || undefined }}
          // At rest again: the images that slid away can go.
          onTransitionEnd={(e) => e.target === e.currentTarget && tidy()}
        >
          {items.map((it, n) =>
            n < span[0] || n > span[1] ? null : <Slide key={it.id} item={it} point={n === index ? point : undefined} at={n} current={n === i} load={n === i || here} view={n === i ? view : atRest} moving={n === i && gesture.current !== null} onSettled={onSettled} />,
          )}
        </div>
      </div>
      <div className="viewer-controls" hidden={hideViewer} inert={replying}>
        {items.length > 1 && (
          <>
            <div className="viewer-group">
              <button type="button" className="icon-btn" onClick={() => jump(i - 1)} aria-disabled={i === 0} aria-label="Previous image" title="Previous image (←)">
                <IconBack />
              </button>
              <span className="viewer-count">{i + 1} / {items.length}</span>
              <button type="button" className="icon-btn viewer-next" onClick={() => jump(i + 1)} aria-disabled={i === items.length - 1} aria-label="Next image" title="Next image (→)">
                <IconBack />
              </button>
            </div>
            <div ref={pickerRef} className="viewer-picker" role="group" aria-label="Choose image">
              {items.map((image, n) => (
                <button type="button" key={image.id} aria-label={`Show ${image.filename}`} title={image.filename}
                  aria-current={n === i} onClick={() => jump(n)}>
                  {image.thumb_url ? <img src={image.thumb_url} alt="" loading="lazy" /> : n + 1}
                </button>
              ))}
            </div>
          </>
        )}
        {onReply && (
          <button ref={reply} type="button" className="icon-btn viewer-reply" aria-label="Reply to image"
            title="Reply to image or mark a point" onClick={() => setPanel("reply")}>
            <IconReply aria-hidden /><span>Reply</span>
          </button>
        )}
        <div className="viewer-group">
          <button type="button" className="icon-btn" aria-label="Zoom out" title="Zoom out (−)" aria-disabled={view.scale === 1} onClick={() => zoom(1 / 1.5)}>
            <IconMinus />
          </button>
          <button type="button" className="viewer-fit" aria-label="Fit image" title="Reset zoom (0)" onClick={() => setView(atRest)}>
            {view.scale === 1 ? "Fit" : `${Math.round(view.scale * 100)}%`}
          </button>
          <button type="button" className="icon-btn" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoom(1.5)}>
            <IconPlus />
          </button>
        </div>
      </div>
      {replying && onReply && <ImageReply item={item} index={i} stage={bodyRef} onCancel={finishPanel} onReply={onReply} />}
    </dialog>
  );
}

/** A draft preview reads the local file. It stays available during an
 * upload or after a failure, without starting a second request. */
function UploadPreview({ item, thumb, open }: {
  item: PendingUpload; thumb: (el: HTMLImageElement | null) => void; open: () => void;
}) {
  const { file, progress, error, attachment } = item;
  const status = useId();
  const [url, setURL] = useState<string>();
  const isImage = file.type.startsWith("image/");
  useEffect(() => {
    if (!isImage) return;
    const src = URL.createObjectURL(file);
    setURL(src);
    return () => URL.revokeObjectURL(src);
  }, [file, isImage]);
  const percent = Math.round(progress * 100);
  const extension = /\.([a-z0-9]{1,5})$/i.exec(file.name)?.[1]?.toUpperCase();
  const label = (
    <>
      <span className="upload-preview">{url ? <img ref={thumb} src={url} alt="" /> : <IconFile aria-hidden />}</span>
      <span className="upload-info">
        <span dir="auto" className="upload-name">{file.name}</span>
        <span id={status} className="upload-state" data-extension={attachment ? extension : undefined}>
          {error ? "Failed" : attachment ? humanSize(file.size) : percent >= 100 ? "Processing…" : `Uploading ${percent}%`}
        </span>
      </span>
    </>
  );
  const title = `Preview ${file.name}`;
  if (isImage) return (
    <button type="button" className="upload-file" aria-haspopup="dialog" aria-label={title}
      title={title} aria-describedby={status} disabled={!url} onClick={open}>{label}</button>
  );
  return canPreviewText(file)
    ? <TextPreviewButton className="upload-file" file={file} title={title} aria-describedby={status}>{label}</TextPreviewButton>
    : <span className="upload-file">{label}</span>;
}

export function UploadTray({ threadId, items, onRemove, onRetry }: {
  threadId: string;
  items: PendingUpload[];
  onRemove: (key: string) => void;
  onRetry: (key: string) => void;
}) {
  const failed = items.find(u => u.error);
  const tray = useRef<HTMLDivElement>(null);
  const thumbs = useRef(new Map<string, HTMLImageElement>());
  const [gallery, setGallery] = useState<{ images: Attachment[]; index: number }>();
  // Borrow the thumbnail URLs instead of reading the files again. Snapshot
  // the order on open so upload progress cannot reset a zoom or comparison.
  const open = (key: string) => {
    const images: Attachment[] = [];
    for (const { key: id, file } of items) {
      const img = thumbs.current.get(id);
      if (!img) continue;
      images.push({
        id, thread_id: threadId, message_id: null, kind: "image", url: img.src, thumb_url: img.src,
        filename: file.name, content_type: file.type, size: file.size, created_at: new Date(file.lastModified).toISOString(),
        width: img.naturalWidth, height: img.naturalHeight,
      });
    }
    const index = images.findIndex(image => image.id === key);
    if (index >= 0) setGallery({ images, index });
  };
  useLayoutEffect(() => {
    if (gallery?.images.some(img => !thumbs.current.has(img.id))) setGallery(undefined);
  }, [gallery, items]);
  // Reveal a newly added or failed file without scrolling the transcript.
  const reveal = failed?.key ?? items.at(-1)?.key;
  useLayoutEffect(() => {
    const box = tray.current;
    if (!box) return;
    const item = box.querySelector(".error") ?? box.lastElementChild;
    if (!item) return;
    const bounds = box.getBoundingClientRect();
    const row = item.getBoundingClientRect();
    if (row.left < bounds.left) box.scrollLeft += row.left - bounds.left;
    else if (row.right > bounds.right) box.scrollLeft += row.right - bounds.right;
  }, [reveal]);
  if (!items.length) return null;
  return (
    <div className="upload-drafts">
      {failed && (
        <div className="upload-issue">
          <span role="alert"><strong dir="auto">{failed.file.name}</strong> · {failed.error}</span>
          <button type="button" aria-label={`Retry upload of ${failed.file.name}`} onClick={() => onRetry(failed.key)}>
            <IconRefresh aria-hidden /> Retry
          </button>
        </div>
      )}
      <div className="upload-tray" ref={tray}>
        {items.map(u => {
          const percent = Math.round(u.progress * 100);
          return (
            <div key={u.key} className={`upload-item${u.error ? " error" : ""}`} title={u.error ?? u.file.name}>
              <UploadPreview item={u} open={() => open(u.key)} thumb={el => {
                if (el) thumbs.current.set(u.key, el);
                else thumbs.current.delete(u.key);
              }} />
              {!u.attachment && !u.error && <div className="upload-progress" style={{ width: `${percent}%` }} />}
              <button type="button" className="upload-remove" aria-label={`Remove ${u.file.name}`} onClick={() => onRemove(u.key)}>
                <IconClose aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
      {gallery && createPortal(
        <ImageViewer draft items={gallery.images} index={gallery.index} onClose={() => setGallery(undefined)} />,
        document.body,
      )}
    </div>
  );
}
