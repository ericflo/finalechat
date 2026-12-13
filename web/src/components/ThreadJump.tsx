import { useState, type ReactNode, type RefObject } from "react";
import { capturePlace, restorePlace } from "../lib/threadPlace";
import { toast } from "../lib/store";
import { IconBook, IconClose, IconDown, IconLatest } from "./Icons";

type Props = {
  children?: ReactNode;
  list: RefObject<HTMLDivElement | null>;
  atBottom: boolean;
  arrivals: { count: number; first: string } | null;
  onCatchUp: () => void;
  onLatest: (behavior: ScrollBehavior) => void;
};

export function ThreadJump({ list, atBottom, arrivals, onCatchUp, onLatest, children }: Props) {
  const [bookmark, setBookmark] = useState<{
    place: NonNullable<ReturnType<typeof capturePlace>>;
    readingBatch: boolean;
  } | null>(null);
  // A burst can span many screens. Keep the original line through both
  // jumps if the reader checks the first update and then skips to the end.
  const catchUp = () => {
    if (!list.current || !arrivals) return;
    const start = bookmark?.place ?? capturePlace(list.current);
    if (!restorePlace(list.current, [{ key: arrivals.first, offset: 12 }], true)) return;
    if (start) setBookmark({ place: start, readingBatch: true });
    onCatchUp();
  };
  const latest = () => {
    const remaining = document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
    const start = bookmark?.readingBatch ? bookmark.place :
      list.current && remaining > window.innerHeight / 2 ? capturePlace(list.current) : null;
    if (start) setBookmark({ place: start, readingBatch: false });
    // Scrolling through hundreds of messages costs over a second and
    // makes the text streak past. Animate only nearby destinations.
    const animate = remaining < 3 * window.innerHeight && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    onLatest(animate ? "smooth" : "instant");
  };
  const resume = () => {
    if (!bookmark || !list.current) return;
    setBookmark(null);
    if (!restorePlace(list.current, bookmark.place, true)) toast("Those messages are no longer available.", "error");
  };

  if (atBottom && !bookmark) return null;
  const batch = !atBottom && arrivals;
  // Back should not take over a moving Latest button during smooth scroll.
  const showBack = !batch && (atBottom || bookmark?.readingBatch);
  return (
    <div className="jump-dock">
      {!atBottom && children}
      {batch && (
        <div className="jump-pill has-new">
          <button type="button" onClick={catchUp} title="Read from the first new message"
            aria-label={batch.count === 1 ? "Read 1 new message" : `Read ${batch.count} new messages from the start`}>
            <IconDown aria-hidden />{batch.count} new
          </button>
        </div>
      )}
      <div className="jump-pill">
        {showBack && <button type="button" onClick={resume} aria-label="Back to reading">
          <IconBook aria-hidden /><span>Back<span className="jump-detail"> to reading</span></span>
        </button>}
        {atBottom ? (
          <button type="button" className="jump-dismiss" aria-label="Dismiss reading position" onClick={() => setBookmark(null)}>
            <IconClose aria-hidden />
          </button>
        ) : (
          <button type="button" className={showBack ? "jump-end" : undefined} onClick={latest}
            aria-label="Jump to latest" title="Jump to latest">
            {batch || showBack ? <IconLatest aria-hidden /> : <IconDown aria-hidden />}
            {!showBack && "Latest"}
          </button>
        )}
      </div>
    </div>
  );
}
