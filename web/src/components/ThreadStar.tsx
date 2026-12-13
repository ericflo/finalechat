import { toast, updateThread } from "../lib/store";
import type { Thread } from "../lib/types";

export function ThreadStar({ filled = true }: { filled?: boolean }) {
  return (
    <svg width="18" height="18" className={filled ? "thread-star" : undefined} viewBox="0 0 24 24"
      role={filled ? "img" : undefined} aria-label={filled ? "Starred" : undefined} aria-hidden={!filled}
      fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="m12 2 3.1 6.5 7.1 1-5.15 5 1.25 7-6.3-3.4-6.3 3.4 1.25-7-5.15-5 7.1-1Z" />
    </svg>
  );
}

export function StarAction({ thread, disabled, compact, onClose }: { thread: Thread; disabled?: boolean; compact?: boolean; onClose: () => void }) {
  const toggle = async () => {
    onClose();
    const starred = !thread.starred;
    try {
      await updateThread(thread.id, { starred });
      toast(starred ? "Thread starred" : "Star removed", "success", {
        label: "Undo",
        onClick: () => void updateThread(thread.id, { starred: !starred }).catch(e => toast(e.message, "error")),
      });
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn’t update this thread.", "error");
    }
  };
  return (
    <button type="button" className="item" aria-label={thread.starred ? "Remove star" : "Star thread"} disabled={disabled} onClick={toggle}>
      <ThreadStar filled={!!thread.starred} />{compact ? (thread.starred ? "Unstar" : "Star") : thread.starred ? "Remove star" : "Star thread"}
    </button>
  );
}
