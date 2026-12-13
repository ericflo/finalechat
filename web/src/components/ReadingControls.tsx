import { useEffect, useRef } from "react";
import { chatSizes, setChatSize, useChatSize } from "../lib/appearance";
import { toast } from "../lib/store";
import { ChatLayoutPicker } from "./AppearancePicker";
import { IconCheck } from "./Icons";
import "./reading-controls.css";

/** Occupies the title bar so the message being adjusted remains visible. */
export function ReadingControls({ onClose }: { onClose: () => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const size = useChatSize();
  const index = chatSizes.indexOf(size);
  const choose = (i: number) => {
    const next = chatSizes[i];
    if (next && !setChatSize(next)) toast("Chat text changed for this tab only. Browser storage is unavailable.");
  };
  useEffect(() => {
    bar.current?.querySelector<HTMLInputElement>("input:checked")?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={bar} className="reading-controls" role="group" aria-label="Text size and layout on this device"
      onKeyDown={e => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}>
      <span className="reading-label">Chat display<small>On this device</small></span>
      <ChatLayoutPicker />
      <div className="reading-size" role="group" aria-label="Chat text size">
        <button type="button" aria-label="Smaller text" title="Smaller text"
          aria-disabled={index === 0} onClick={() => choose(index - 1)}>A−</button>
        <button type="button" className="reading-reset" title="Reset text size" aria-label="Reset text size"
          onClick={() => choose(1)}><span aria-live="polite">{size.label}</span></button>
        <button type="button" aria-label="Larger text" title="Larger text"
          aria-disabled={index === chatSizes.length - 1} onClick={() => choose(index + 1)}>A+</button>
      </div>
      <button type="button" className="icon-btn reading-done" aria-label="Done" title="Done (Esc)" onClick={onClose}>
        <IconCheck aria-hidden />
      </button>
    </div>
  );
}
