import { useState, type ReactNode, type RefObject } from "react";
import { capturePlace, restorePlace } from "../lib/threadPlace";
import { toast } from "../lib/store";
import { IconBook, IconClose, IconDown } from "./Icons";

type Props = {
  children?: ReactNode;
  list: RefObject<HTMLDivElement | null>;
  atBottom: boolean;
  unseen: number;
  onLatest: (behavior: ScrollBehavior) => void;
};

export function ThreadJump({ list, atBottom, unseen, onLatest, children }: Props) {
  const [place, setPlace] = useState<ReturnType<typeof capturePlace>>(null);
  const latest = () => {
    const remaining = document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
    if (list.current && remaining > window.innerHeight / 2) setPlace(capturePlace(list.current));
    // Scrolling through hundreds of messages costs over a second and
    // makes the text streak past. Animate only nearby destinations.
    const animate = remaining < 3 * window.innerHeight && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    onLatest(animate ? "smooth" : "instant");
  };
  const resume = () => {
    if (!place || !list.current) return;
    setPlace(null);
    if (!restorePlace(list.current, place, true)) toast("Those messages are no longer available.", "error");
  };

  if (atBottom && !place) return null;
  return (
    <div className="jump-dock">
      {!atBottom && children}
      <div className={`jump-pill${unseen > 0 && !atBottom ? " has-new" : ""}`}>
        <button type="button" onClick={atBottom ? resume : latest}
          aria-label={atBottom ? "Back to reading" : unseen ? `${unseen} new ${unseen === 1 ? "message" : "messages"}, jump to latest` : "Jump to latest"}>
          {atBottom ? <><IconBook aria-hidden /> Back to reading</> : <><IconDown aria-hidden />{unseen ? `${unseen} new` : "Latest"}</>}
        </button>
        {atBottom && <button type="button" className="jump-dismiss" aria-label="Dismiss reading position" onClick={() => setPlace(null)}>
          <IconClose aria-hidden />
        </button>}
      </div>
    </div>
  );
}
