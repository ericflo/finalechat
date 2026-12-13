import { useState, type RefObject } from "react";
import { toast } from "../lib/store";
import { IconBook, IconClose, IconDown } from "./Icons";

const rows = (list: HTMLElement) => Array.from(list.querySelectorAll<HTMLElement>('.msg[id], [data-question-id]'));
const key = (row: HTMLElement) => row.id || `question-${row.dataset.questionId}`;
const headerBottom = () => document.querySelector(".thread-page .topbar")?.getBoundingClientRect().bottom ?? 0;

// Save the first visible message relative to the sticky header. Earlier
// messages can reflow, and either the header or the reader's device can
// change size. Keep neighbors too in case the agent deletes that message.
function remember(list: HTMLElement) {
  const top = headerBottom();
  const all = rows(list);
  // Skip a clipped footer when the next message starts just below it.
  const i = all.findIndex(row => {
    const bounds = row.getBoundingClientRect();
    return bounds.bottom - top >= Math.min(bounds.height, 32);
  });
  if (i < 0) return null;
  return [all[i], all[i + 1], all[i - 1]].flatMap(row =>
    row ? [{ key: key(row), offset: row.getBoundingClientRect().top - top }] : []);
}

type Props = {
  list: RefObject<HTMLDivElement | null>;
  atBottom: boolean;
  unseen: number;
  onLatest: () => void;
};

export function ThreadJump({ list, atBottom, unseen, onLatest }: Props) {
  const [place, setPlace] = useState<ReturnType<typeof remember>>(null);
  const latest = () => {
    const remaining = document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
    if (list.current && remaining > window.innerHeight / 2) setPlace(remember(list.current));
    onLatest();
  };
  const resume = () => {
    if (!place || !list.current) return;
    setPlace(null);
    const current = new Map(rows(list.current).map(row => [key(row), row]));
    for (const anchor of place) {
      const row = current.get(anchor.key);
      if (!row) continue;
      row.tabIndex = -1;
      row.focus({ preventScroll: true });
      // If a long message collapsed, keep the message itself on screen.
      const offset = anchor.offset < -row.offsetHeight ? 0 : anchor.offset;
      window.scrollBy(0, row.getBoundingClientRect().top - headerBottom() - offset);
      return;
    }
    toast("Those messages are no longer available.", "error");
  };

  if (atBottom && !place) return null;
  return (
    <div className="jump-dock">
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
