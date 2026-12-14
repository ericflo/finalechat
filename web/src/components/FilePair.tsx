import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { onMessageRemoved } from "../lib/store";
import type { Attachment } from "../lib/types";
import { IconClose, IconCompare } from "./Icons";
import { ImageComparison } from "./ImageComparison";
import "./file-pair.css";

export type Pair = [Attachment | null, Attachment | null];

// Selections live above the results, which remount on each filename change.
// Keep slot B in place if A is removed, including by a live deletion.
export function useFilePair(thread: string) {
  const [pair, setPair] = useState<Pair | null>(null);
  useEffect(() => onMessageRemoved((owner, id) => {
    if (thread !== owner) return;
    setPair(old => {
      if (!old?.some(file => file?.message_id === id)) return old;
      return [old[0]?.message_id === id ? null : old[0], old[1]?.message_id === id ? null : old[1]];
    });
  }), [thread]);

  const pick = (file: Attachment) => setPair(old => {
    if (!old || file.kind !== "image") return old;
    const [a, b] = old;
    if (a?.id === file.id) return [null, b];
    if (b?.id === file.id) return [a, null];
    return !a ? [file, b] : !b ? [a, file] : old;
  });

  return { pair, pick, toggle: () => setPair(old => old ? null : [null, null]) };
}

export function PairTray({ pair, pick }: { pair: Pair; pick: (file: Attachment) => void }) {
  const [a, b] = pair;
  const tray = useRef<HTMLDivElement>(null);
  return (
    <div className="pair-tray" ref={tray} tabIndex={-1} role="group" aria-label="Selected images">
      {pair.map((file, i) => {
        const slot = i ? "B" : "A";
        return file ? (
          <button key={slot} type="button" className="pair-slot" data-slot={slot}
            aria-label={`Remove image ${slot}, ${file.filename}`} title={file.filename} onClick={event => {
              if (!event.detail) tray.current?.focus({ preventScroll: true });
              pick(file);
            }}>
            {file.thumb_url && <img src={file.thumb_url} alt="" />}
            <span className="pair-tag">{slot}</span>
            <bdi>{file.filename}</bdi>
            <IconClose aria-hidden />
          </button>
        ) : (
          <div key={slot} className="pair-slot empty-slot" data-slot={slot}>
            <span className="pair-tag">{slot}</span><span>Choose image</span>
          </div>
        );
      })}
      <CompareButton className="btn primary" items={a && b ? [a, b] : []} fallback={tray} />
    </div>
  );
}

// Enter the comparison directly from the thread or Files. Done and
// Escape return to the same trigger, even if a sheet is underneath.
export function CompareButton({ items, className, fallback }: {
  items: Attachment[];
  className: string;
  fallback?: RefObject<HTMLElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const launch = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const ready = items.length >= 2;
  useLayoutEffect(() => {
    if (!open) return;
    if (!ready) {
      setOpen(false);
      return;
    }
    const el = dialog.current!;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    el.showModal();
    el.querySelector<HTMLButtonElement>(".compare-done")?.focus();
    return () => {
      el.close();
      document.body.style.overflow = overflow;
      const target = launch.current?.disabled ? fallback?.current : launch.current;
      target?.focus({ preventScroll: true });
    };
  }, [open, ready, fallback]);

  return (
    <>
      <button ref={launch} type="button" className={className} aria-haspopup="dialog" disabled={!ready} onClick={() => setOpen(true)}>
        <IconCompare aria-hidden />Compare
      </button>
      {open && ready && createPortal(
        <dialog ref={dialog} className="viewer" aria-label="Compare selected images" onCancel={event => {
          event.preventDefault();
          setOpen(false);
        }}>
          <ImageComparison items={items} index={0} onDone={() => setOpen(false)} />
        </dialog>, document.body
      )}
    </>
  );
}
