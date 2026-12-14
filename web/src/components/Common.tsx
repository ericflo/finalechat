import { Component, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ErrorInfo, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { besideRow } from "../lib/besideRow";
import { fitToKeyboard } from "../lib/fitToKeyboard";
import { linkSegments } from "../lib/links";
import { onLinkClick, type LinkOptions } from "../lib/router";
import { dismissToast, getState, toast, useStore, type Toast } from "../lib/store";
import { useToastSwipe } from "./useToastSwipe";
import { SheetHandle } from "./SheetHandle";
import { IconCheck, IconClose, IconCopy } from "./Icons";

type LinkProps = {
  href: string;
  children: ReactNode;
  className?: string;
  onClick?: () => void;
} & LinkOptions & Record<string, unknown>;

export function Link({ href, children, className, onClick, resumeFrom, passage, occurrence, ...rest }: LinkProps) {
  return (
    <a
      href={href}
      className={className}
      onClick={(e) => {
        onClick?.();
        onLinkClick(e, { resumeFrom, passage, occurrence });
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

/** Plain text whose bare URLs are links that open outside the app, like
 * links in messages do. A tap on one never also toggles what it sits in. */
export function Linkified({ text }: { text: string }) {
  return (
    <>
      {linkSegments(text).map((seg, i) =>
        typeof seg === "string" ? (
          seg
        ) : (
          <a key={i} href={seg.url} target="_blank" rel="noopener noreferrer nofollow" onClick={(e) => e.stopPropagation()}>
            {seg.url}
          </a>
        ),
      )}
    </>
  );
}

/** Toasts stack (newest at the bottom), may carry one action, and live in a
 * region that always exists so assistive tech announces changes. */
function ToastItem({ item }: { item: Toast }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const { id, kind, text, action, detail } = item;
  const { held, begin } = useToastSwipe(() => dismissToast(id));
  const paused = hovered || focused || held;
  const duration = action ? 8000 : kind === "error" ? Math.max(6000, 2000 + text.length * 55) : 3200;
  // Give readers the full timeout after they move away. Keep the action
  // available for as long as they are tabbing through the notification.
  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => dismissToast(id), duration);
    return () => window.clearTimeout(timer);
  }, [id, duration, paused]);

  // A tap or keyboard activation moves on from a simple confirmation.
  // Capture before the next action can post its own feedback. Keep
  // notices with Undo, Retry or another action until their timer ends.
  useEffect(() => {
    if (kind !== "success" || action) return;
    const resume = (event: MouseEvent) => {
      if (event.target instanceof Element && !event.target.closest(".toast-host")) dismissToast(id);
    };
    window.addEventListener("click", resume, true);
    return () => window.removeEventListener("click", resume, true);
  }, [id, kind, action]);

  return (
    <div className={`toast ${kind}`} role={kind === "error" ? "alert" : undefined}
      onPointerDown={begin}
      onPointerEnter={e => { if (e.pointerType === "mouse") setHovered(true); }}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}>
      {kind === "success" && <span className="toast-check"><IconCheck aria-hidden /></span>}
      <span className="toast-text">
        <span>{text}</span>
        {detail && <bdi className="toast-detail" title={detail}>{detail}</bdi>}
      </span>
      {action && (
        <button type="button" className="toast-action" onClick={() => {
          dismissToast(id);
          action.onClick();
        }}>
          {action.label}
          {!paused && <span aria-hidden className="toast-countdown" style={{ animationDuration: duration + "ms" }} />}
        </button>
      )}
      <button type="button" className="toast-close" aria-label="Dismiss notification" onClick={() => dismissToast(id)}>
        <IconClose />
      </button>
    </div>
  );
}

export function ToastHost() {
  const toasts = useStore((s) => s.toasts);
  const coveredThrough = useSyncExternalStore(subscribeSheets, () => sheetStack.at(-1)?.coveredThrough ?? 0);
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {toasts.map(item => item.id > coveredThrough && <ToastItem key={item.id} item={item} />)}
    </div>
  );
}

export function Toggle({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? "on" : ""}`} disabled={disabled} onClick={() => onChange(!on)} />
  );
}

// Clear a previous check mark when a new copy starts, even when the new
// write is blocked. Late clipboard permission results must not restore it.
let copyAttempt = 0;
async function copyForFeedback(text: string): Promise<boolean | null> {
  const attempt = ++copyAttempt;
  window.dispatchEvent(new Event("finalechat:copy-start"));
  try {
    await navigator.clipboard.writeText(text);
    return attempt === copyAttempt ? true : null;
  } catch {
    return attempt === copyAttempt ? false : null;
  }
}

type CopyButtonProps = {
  children?: ReactNode;
  text: string;
  className?: string;
  label?: string;
  showLabel?: boolean;
  icon?: ReactNode;
  confirmation?: string;
  onResult?: (copied: boolean) => void;
};

export function CopyButton({ text, className = "copy", label = "Copy", showLabel = false, icon, confirmation, onResult, children }: CopyButtonProps) {
  const [copiedAt, setCopiedAt] = useState<number | null>(null);
  const done = copiedAt !== null;
  useEffect(() => {
    if (copiedAt === null) return;
    // A second copy replaces the clipboard, even while the first check
    // mark is still visible. Never broadcast the copied contents.
    const reset = () => setCopiedAt(null);
    const timer = setTimeout(reset, 1600);
    window.addEventListener("copy", reset);
    window.addEventListener("finalechat:copy-start", reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("copy", reset);
      window.removeEventListener("finalechat:copy-start", reset);
    };
  }, [copiedAt]);
  return (
    <button
      type="button"
      className={className}
      aria-label={done ? "Copied" : label}
      title={done ? "Copied" : label}
      onClick={async () => {
        const copied = await copyForFeedback(text);
        if (copied === null) return;
        onResult?.(copied);
        if (copied) {
          setCopiedAt(Date.now());
          if (confirmation) toast(confirmation, "success");
        } else if (!onResult) {
          toast("Could not copy. Select the text to copy it manually.", "error");
        }
      }}
    >
      {done ? <IconCheck /> : icon ?? <IconCopy />}
      {children ?? (showLabel && (done ? "Copied" : label))}
    </button>
  );
}

export function ManualCopy({ text, backLabel, onBack }: { text: string; backLabel: string; onBack: () => void }) {
  return (
    <>
      <p>Clipboard access is blocked. Select the text below and copy it manually.</p>
      <textarea className="manual-copy" aria-label="Text to copy" dir="auto" readOnly value={text}
        autoFocus onFocus={e => e.target.select()} />
      <button type="button" className="btn block" onClick={onBack}>{backLabel}</button>
    </>
  );
}

/** The controls are added after Markdown sanitization. Copy the literal
 * code only, excluding any adjacent punctuation and toolbar labels. */
export async function copyCode(button: HTMLButtonElement) {
  const snippet = button.closest(".snippet-line")?.querySelector("code");
  const code = snippet ?? button.closest(".code-block")?.querySelector("pre");
  if (!code) return;
  const copied = await copyForFeedback(code.textContent ?? "");
  if (copied) {
    const reset = () => {
      if (snippet) button.title = "Copy snippet";
      else button.textContent = "Copy";
      button.setAttribute("aria-label", snippet ? "Copy snippet" : "Copy code");
      window.removeEventListener("finalechat:copy-start", reset);
      window.removeEventListener("copy", reset);
      window.clearTimeout(timer);
    };
    const timer = window.setTimeout(reset, 1600);
    window.addEventListener("finalechat:copy-start", reset);
    window.addEventListener("copy", reset);
    if (snippet) button.title = "Copied";
    else button.textContent = "Copied";
    button.setAttribute("aria-label", "Copied");
  } else if (copied === false) {
    toast("Could not copy. Select the code to copy it manually.", "error");
  }
}

export function Snippet({ title, code }: { title?: string; code: string }) {
  return (
    <>
      {title && <div className="snippet-title">{title}</div>}
      <div className="snippet-wrap">
        <pre className="snippet">{code}</pre>
        <CopyButton text={code} />
      </div>
    </>
  );
}

// Twelve hues that stay distinct from each other and readable under white or
// dark text; a hash picks one per agent name so every agent keeps its colour.
const hues = [4, 24, 44, 88, 142, 168, 196, 214, 238, 262, 292, 330];

/** Deterministic colour per agent name so each agent is recognisable at a glance. */
export function Avatar({ name, small }: { name: string; small?: boolean }) {
  const label = name.trim() || "?";
  let h = 0;
  for (const ch of label.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = hues[h % hues.length] as number;
  const initials = label
    .split(/[\s\-_/:.·]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  // Ink is chosen from the brighter gradient stop's luminance, so initials
  // stay readable on every hue.
  const a1 = { h: hue, s: 60, l: 50 };
  const a2 = { h: (hue + 30) % 360, s: 68, l: 56 };
  const light = luminance(a2) > 0.32 || luminance(a1) > 0.32;
  const style = {
    "--a1": `hsl(${a1.h} ${a1.s}% ${a1.l}%)`,
    "--a2": `hsl(${a2.h} ${a2.s}% ${a2.l}%)`,
    color: light ? "#16161a" : "#fff",
  } as React.CSSProperties;
  return (
    <div className={`avatar ${small ? "small" : ""}`} style={style} aria-hidden>
      {initials || "?"}
    </div>
  );
}

/** Relative luminance of an HSL colour, for picking readable text. */
function luminance({ h, s, l }: { h: number; s: number; l: number }): number {
  const sat = s / 100;
  const lig = l / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lig - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const lin = (v: number) => {
    const s = v + m;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** How many sheets hold the page still; the thread's scroll tracking ignores
 * scroll events while one is open. */
const sheetStack: { coveredThrough: number }[] = [];
const sheetListeners = new Set<() => void>();
function subscribeSheets(notify: () => void) {
  sheetListeners.add(notify);
  return () => { sheetListeners.delete(notify); };
}
export let sheetsOpen = 0;

// Nested sheets can leave together on navigation, with the outer sheet
// unmounting first. Save the original page once so an inner sheet never
// restores a fixed body after the last overlay has gone away.
let releasePage: (() => void) | undefined;
function holdPage() {
  if (sheetsOpen++ === 0) {
    const path = location.pathname;
    const y = window.scrollY;
    const style = document.body.style;
    const { overflow, position, top, width } = style;
    Object.assign(style, { overflow: "hidden", position: "fixed", top: `-${y}px`, width: "100%" });
    releasePage = () => {
      Object.assign(style, { overflow, position, top, width });
      if (location.pathname === path) window.scrollTo(0, y);
    };
  }
  return () => {
    if (--sheetsOpen) return;
    releasePage?.();
    releasePage = undefined;
  };
}

/** Pointers currently down anywhere. A sheet opened while one is held (a
 * long press) waits for it to lift before it takes taps; one opened from
 * the keyboard or after a completed tap is live at once. */
let pointersDown = 0;
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => pointersDown++, true);
  const up = () => {
    pointersDown = Math.max(0, pointersDown - 1);
  };
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
}

// A responsive sheet can have inactive panes in the DOM. A hidden control
// cannot receive focus or serve as either end of the Tab loop.
function sheetControls(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>("input, textarea, select, button, [href], [tabindex]"))
    .filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[inert]") &&
      el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible");
}

/** Bottom sheet: locks the page behind it, traps focus, restores it on close.
 * A sheet opened by a long press ignores the click that the finger's lift
 * produces, so the gesture can neither dismiss it nor pick an item. */
export function Sheet({ onClose, children, label, className = "", fitKeyboard = false, anchor }: {
  onClose: () => void;
  children: ReactNode;
  label?: string;
  className?: string;
  fitKeyboard?: boolean;
  anchor?: HTMLElement;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // The first Enter can arrive before an effect-driven render. A sheet
  // opened by a completed click or the keyboard needs no guard at all.
  const armed = useRef(pointersDown === 0);

  useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    anchor.dataset.actionsOpen = "";
    const detach = besideRow(anchor, ref.current);
    return () => { delete anchor.dataset.actionsOpen; detach(); };
  }, [anchor]);

  useLayoutEffect(() => {
    if (fitKeyboard) return fitToKeyboard(ref.current?.parentElement ?? null);
  }, [fitKeyboard]);

  useEffect(() => {
    if (armed.current) return;
    // Opened under a held finger: arm shortly after it lifts, or at the next
    // press or keystroke, which is a new gesture. Never on a clock alone.
    let timer: number | undefined;
    const pressed = () => { armed.current = true; };
    const lifted = () => { timer = window.setTimeout(pressed, 120); };
    const typed = () => { if (!pointersDown) pressed(); };
    // A release between render and subscription must also start the timer.
    if (!pointersDown) lifted();
    window.addEventListener("pointerup", lifted, { once: true, capture: true });
    window.addEventListener("pointercancel", lifted, { once: true, capture: true });
    window.addEventListener("pointerdown", pressed, { once: true, capture: true });
    window.addEventListener("keydown", typed, true);
    return () => {
      window.removeEventListener("pointerup", lifted, true);
      window.removeEventListener("pointercancel", lifted, true);
      window.removeEventListener("pointerdown", pressed, true);
      window.removeEventListener("keydown", typed, true);
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const release = holdPage();
    const controls = ref.current ? sheetControls(ref.current) : [];
    const initial = controls.find(el => el.hasAttribute("data-sheet-focus")) ?? controls[0];
    initial?.focus({ preventScroll: true });
    return () => {
      release();
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  // Sheets stack (a picker over a form): keys belong to the top one only, so
  // Escape closes one sheet, not every sheet open.
  useLayoutEffect(() => {
    // Already visible notices must not cover the new sheet. Drop old
    // confirmations and unmount other toasts to pause their timers (Undo,
    // Retry). Feedback generated inside the sheet can still appear.
    const previous = getState().toasts;
    const me = { coveredThrough: previous.at(-1)?.id ?? 0 };
    sheetStack.push(me);
    for (const notice of previous) {
      if (notice.kind === "success" && !notice.action) dismissToast(notice.id);
    }
    sheetListeners.forEach(notify => notify());
    const onKey = (e: KeyboardEvent) => {
      if (sheetStack[sheetStack.length - 1] !== me) return;
      // A native modal opened from this sheet owns Escape and Tab until
      // its cancel handler closes it (image viewer, file preview).
      if (e.target instanceof Element && e.target.closest("dialog[open]")) return;
      if (e.key === "Escape") onCloseRef.current();
      if (e.key === "Tab" && ref.current) {
        const items = sheetControls(ref.current);
        if (items.length === 0) return;
        const firstEl = items[0] as HTMLElement;
        const lastEl = items[items.length - 1] as HTMLElement;
        if (e.shiftKey && document.activeElement === firstEl) {
          e.preventDefault();
          lastEl.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      sheetStack.splice(sheetStack.indexOf(me), 1);
      sheetListeners.forEach(notify => notify());
    };
  }, []);

  const swallowUnarmed = (e: ReactPointerEvent | React.MouseEvent) => {
    if (!armed.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  return (
    <div
      className={`sheet-backdrop ${className}`} data-anchored={anchor ? "" : undefined}
      onClickCapture={swallowUnarmed}
      onPointerDown={(e) => {
        if (armed.current && e.isPrimary && e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={ref} className="sheet" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        {!anchor && <SheetHandle close={onCloseRef} />}
        {children}
      </div>
    </div>
  );
}

/** A confirmation that looks like the rest of the app instead of a system alert. */
export function ConfirmSheet({
  title,
  body,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet onClose={onClose} label={title}>
      <div className="confirm">
        <h2>{title}</h2>
        {body && <p>{body}</p>}
        <div className="confirm-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn ${danger ? "danger" : "primary"}`}
            onClick={() => {
              onClose();
              onConfirm();
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

export function Spinner() {
  return <span className="spinner" aria-label="Loading" />;
}

/** Catches a render error so one bad message cannot blank an installed app. */
export class ErrorBoundary extends Component<{ children: ReactNode; fallback?: (reset: () => void) => ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("render failed", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      const reset = () => this.setState({ error: null });
      if (this.props.fallback) return this.props.fallback(reset);
      return (
        <div className="centered">
          <div className="card auth-card">
            <h1 style={{ fontSize: 20 }}>Something broke</h1>
            <p style={{ color: "var(--text-2)", margin: "8px 0 16px" }}>{this.state.error.message}</p>
            <button type="button" className="btn primary block" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
