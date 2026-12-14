import { useState } from "react";
import { createPortal } from "react-dom";
import { threadTitle } from "../lib/inbox";
import { useStore } from "../lib/store";
import type { Attachment, Thread } from "../lib/types";
import { usePreviewRevision } from "../lib/useRecentMessages";
import { useWideLayout } from "../lib/useWideLayout";
import { ImageViewer } from "./Attachments";
import { Link } from "./Common";
import { IconChevron, IconClose, IconPin } from "./Icons";
import { PreviewContent } from "./ThreadPreview";
import "./pinned-preview.css";

// A preview never becomes the active conversation. Only following its
// heading opens the thread, including the pending question if there is one.
export function PinnedPreview({ thread, current, onClose, reader }: {
  thread: Thread; current: boolean; onClose: () => void; reader: HTMLElement | null;
}) {
  const beside = useWideLayout("beside");
  const [revision] = usePreviewRevision();
  const [viewing, setViewing] = useState<{ items: Attachment[]; index: number }>();
  const pending = useStore(s => s.pending.find(q => q.thread_id === thread.id));
  const title = threadTitle(thread);
  const path = "/t/" + encodeURIComponent(thread.id) + (pending ? "?q=" + encodeURIComponent(pending.id) : "");
  return (
    <section className="thread-preview pinned-preview" aria-label="Pinned preview">
      <header>
        <IconPin aria-hidden />
        {current ? <strong dir="auto">{title}</strong> : (
          <Link href={path} title={title} aria-label={`Open pinned thread · ${title}`}>
            <strong dir="auto">{title}</strong>
            {thread.unread_count > 0 && <span className="unread-count">{thread.unread_count}</span>}
            <IconChevron aria-hidden />
          </Link>
        )}
        <button type="button" className="icon-btn" aria-label="Unpin preview" title="Unpin preview" onClick={onClose}>
          <IconClose aria-hidden />
        </button>
      </header>
      {!current && <PreviewContent thread={thread} pinnedRevision={revision} reader={beside ? reader : null}
        onOpen={(items, index) => setViewing({ items, index })} />}
      {viewing && createPortal(<ImageViewer {...viewing} onClose={() => setViewing(undefined)} />, document.body)}
    </section>
  );
}
