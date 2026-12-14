import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { listenForDrag } from "../lib/drag";
import { onMessageRemoved } from "../lib/store";
import { sheetsOpen } from "./Common";
import { IconClose, IconSearch } from "./Icons";
import { exchanges, type Exchange } from "./exchanges";
import { ExchangeText } from "./PromptNavigation";
import type { ThreadItem } from "./ThreadSearch";
import "./find-button.css";

type Browse = {
  rows: Exchange[];
  x: number;
  top: number;
  height: number;
  offset: number;
  step: number;
  fine?: { selected: number; y: number };
  selected: number;
  action: "list" | "jump" | "cancel";
};

type Props = {
  button: RefObject<HTMLButtonElement | null>;
  finding: boolean;
  items: ThreadItem[];
  onClick: () => void;
  onIndex?: () => void;
  onJump: (id: string) => void;
};

export function FindButton({ button, finding, items, onClick, onIndex, onJump }: Props) {
  const [browse, setBrowse] = useState<Browse>();
  const held = useRef(false);
  const stop = useRef<() => void>(undefined);
  const available = !finding && !!onIndex && items.some(it => it.kind === "message" && it.m.sender === "user");
  useLayoutEffect(() => {
    if (!available) setBrowse(undefined);
    return () => stop.current?.();
  }, [available]);

  const start = (down: PointerEvent) => {
    if (!down.isPrimary) return;
    held.current = false;
    if (!available || down.button || down.pointerType === "mouse" ||
        (visualViewport?.scale ?? 1) > 1 || window.innerHeight < 320) return;
    const { clientX: x, clientY: y } = down;
    let state: Browse | undefined;
    // Freeze the order at touch-down. A new message must not change
    // which prompt the reader is about to release on.
    const timer = window.setTimeout(() => {
      const rows = exchanges(items);
      if (sheetsOpen) return cancel();
      held.current = true;
      const top = y + 36;
      const height = visualViewport?.height ?? innerHeight;
      const offset = visualViewport?.offsetTop ?? 0;
      const step = Math.min(44, (height + offset - top - 48) / rows.length);
      if (height < 226 || step <= 0) {
        cancel();
        onIndex?.();
        return;
      }
      state = { rows, top, height, offset, step, x, selected: rows.length - 1, action: "list" };
      setBrowse(state);
    }, 380);
    const cancel = () => {
      held.current = true;
      stop.current?.();
      setBrowse(undefined);
    };
    const move = (e: PointerEvent) => {
      if (!state) {
        if (Math.hypot(e.clientX - x, e.clientY - y) > 10) cancel();
        return;
      }
      const distance = e.clientY - state.top;
      // On a long history one tick may be only a few pixels. Slide
      // right to anchor the current prompt, then move by 32px per prompt.
      const dx = e.clientX - x;
      const fine = dx > (state.fine ? 28 : 48) && state.step < 20 && state.action === "jump"
        ? state.fine ?? { selected: state.selected, y: e.clientY } : undefined;
      const at = fine ? fine.selected - Math.round((e.clientY - fine.y) / 32)
        : state.rows.length - 1 - Math.floor(distance / state.step);
      const selected = Math.min(state.rows.length - 1, Math.max(0, at));
      const action = dx < -76 ? "cancel" : distance >= 0 ? "jump"
        : state.action === "list" ? "list" : "cancel";
      if (action === state.action && selected === state.selected && state.fine === fine) return;
      state = { ...state, selected, action, fine };
      setBrowse(state);
    };
    const removed = onMessageRemoved((thread) => {
      if (items.some(it => it.kind === "message" && it.m.thread_id === thread)) cancel();
    });
    // The picker is fixed. A live arrival or a late scroll event from
    // closing the index can move the page underneath it.
    const detach = listenForDrag(down, move, e => {
      if (state) move(e);
      stop.current?.();
      setBrowse(undefined);
      if (sheetsOpen || !state) return;
      if (state.action === "jump") onJump(state.rows[state.selected]!.prompt.id);
      else if (state.action === "list") onIndex?.();
    }, cancel, { allowScroll: true });
    stop.current = () => {
      removed();
      clearTimeout(timer);
      detach();
      stop.current = undefined;
    };
  };

  return (
    <>
      <button type="button" ref={button} className="icon-btn" aria-label={finding ? "Close search" : "Find in thread"}
        aria-expanded={finding} title={finding ? "Close search" : "Find in thread (Ctrl/⌘ K)"}
        data-skim={available ? "" : undefined}
        aria-description={available ? "Hold and slide down to browse your messages" : undefined}
        onPointerDown={e => start(e.nativeEvent)}
        onContextMenu={e => { if (stop.current) e.preventDefault(); }}
        onClick={e => { if (!held.current || !e.detail) onClick(); }}>
        {finding ? <IconClose /> : <IconSearch />}
      </button>
      {browse && createPortal(<Skim {...browse} />, document.body)}
    </>
  );
}

function Skim({ rows, x, top, height, offset, step, selected, action, fine }: Browse) {
  const y = (rows.length - selected - .5) * step;
  const margin = Math.min(132, height / 2);
  const markers = useMemo(() => rows.map((row, i) => row.important &&
    <i key={row.prompt.id} style={{ top: (rows.length - i - .5) * step }} />), [rows, step]);
  return (
    <div className="prompt-skim" aria-hidden data-action={action} data-short={height < 276 || undefined}>
      <div className="skim-scale" style={{ left: x, top, height: step * rows.length }}>
        <div className="skim-notch" style={{ backgroundSize: `100% ${Math.max(step, 5)}px` }} />
        {markers}
        <div className="skim-position" style={{ top: y }} />
      </div>
      <div className="prompt-preview" style={{
        width: Math.max(174, Math.min(330, x - 40)), right: Math.min(window.innerWidth - 182, window.innerWidth - x + 26),
        top: Math.max(offset + margin, Math.min(offset + height - margin, top + y)),
      }}>
        <ExchangeText shown={rows[selected]!} index={selected} count={rows.length} />
        <footer>
          {action === "jump" ? "Release to jump" : action === "list" ? "Slide down to jump" : "Release to cancel"}
          {action === "list" && <span>Lift for the list</span>}
          {action === "jump" && <span>{fine ? "Fine adjustment" : step < 20 ? "Slide right for precision" : "Slide left to cancel"}</span>}
        </footer>
      </div>
    </div>
  );
}
