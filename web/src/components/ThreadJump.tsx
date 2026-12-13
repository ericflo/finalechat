import type { RefObject } from "react";
import { restorePlace } from "../lib/threadPlace";
import { IconDown, IconLatest } from "./Icons";

type Props = {
  list: RefObject<HTMLDivElement | null>;
  arrivals: { count: number; first: string } | null;
  onCatchUp: () => void;
  onLatest: (behavior: ScrollBehavior) => void;
};

export function ThreadJump({ list, arrivals, onCatchUp, onLatest }: Props) {
  const catchUp = () => {
    if (!list.current || !arrivals) return;
    if (restorePlace(list.current, [{ key: arrivals.first, offset: 12 }], true)) onCatchUp();
  };
  const latest = () => {
    // Animate only nearby destinations. A long scroll streaks past the text.
    const remaining = document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
    const animate = remaining < 3 * window.innerHeight && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    onLatest(animate ? "smooth" : "instant");
  };
  return (
    <div className="thread-jump" role="group" aria-label="Conversation navigation">
      {arrivals && (
        <button type="button" className="jump-count" onClick={catchUp} title="Read from the first new message"
          aria-label={arrivals.count === 1 ? "Read 1 new message" : `Read ${arrivals.count} new messages from the start`}>
          <span>{arrivals.count > 99 ? "99+" : arrivals.count}</span>
        </button>
      )}
      <button type="button" className="jump-latest" onClick={latest} aria-label="Jump to latest" title="Jump to latest">
        {arrivals ? <IconLatest aria-hidden /> : <IconDown aria-hidden />}
      </button>
    </div>
  );
}
