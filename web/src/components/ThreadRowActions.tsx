import { useLayoutEffect, useState } from "react";
import { threadTitle } from "../lib/inbox";
import { deleteThread, toast } from "../lib/store";
import type { Attachment, Thread } from "../lib/types";
import { ImageViewer } from "./Attachments";
import { Avatar, ConfirmSheet, Link, Sheet } from "./Common";
import { IconChevron, IconClose, IconPin } from "./Icons";
import { RenameSheet } from "./ThreadDetails";
import { InboxActions, restoreRowFocus } from "./ThreadEntry";
import { PreviewContent } from "./ThreadPreview";

type Props = {
  thread: Thread;
  onClose: () => void;
  onOpen: () => void;
  anchor?: HTMLElement;
  current?: boolean;
  pinned?: boolean;
  onPin?: (id?: string) => void;
};

export function ThreadRowActions({ thread: t, onClose, onOpen, anchor, current, pinned, onPin }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [viewing, setViewing] = useState<{ items: Attachment[]; index: number } | null>(null);
  const [panel, setPanel] = useState<"actions" | "edit" | "delete">("actions");
  const title = threadTitle(t);
  const pinLabel = pinned ? "Unpin preview" : "Pin preview in sidebar";
  useLayoutEffect(() => anchor && restoreRowFocus(anchor), [anchor]);
  if (panel === "edit") return <RenameSheet thread={t} onClose={onClose} />;
  if (panel === "delete") {
    return (
      <ConfirmSheet
        title="Delete this thread?"
        body={<>Everything in “<bdi>{title}</bdi>” is removed for good. This cannot be undone.</>}
        confirmLabel="Delete thread"
        danger
        onClose={onClose}
        onConfirm={() =>
          deleteThread(t.id)
            .then(() => toast("Thread deleted"))
            .catch((e) => toast(e.message, "error"))
        }
      />
    );
  }

  return (
    <Sheet onClose={onClose} anchor={anchor} label="Thread actions" className="row-actions thread-options">
      <div className="sheet-title">
        <Avatar name={t.agent || title} small />
        <span dir="auto">{title}</span>
        {!current && <button type="button" className="preview-toggle" aria-expanded={expanded}
          onClick={() => setExpanded(open => !open)}>{expanded ? "Hide" : "Preview"}</button>}
        {onPin && <button type="button" className="icon-btn" aria-label={pinLabel} title={pinLabel + " (Shift+Space)"}
          onClick={() => { onPin(pinned ? undefined : t.id); onClose(); }}>
          <IconPin aria-hidden fill={pinned ? "currentColor" : "none"} />
        </button>}
        <button type="button" className="icon-btn" aria-label="Close thread actions" onClick={onClose}><IconClose /></button>
      </div>
      {expanded && (
        <div className="thread-preview inline-preview" role="region" aria-label="Thread preview">
          <PreviewContent thread={t} onOpen={(items, index) => setViewing({ items, index })} />
          <Link href={`/t/${t.id}`} onClick={onOpen}>Open thread <IconChevron aria-hidden /></Link>
        </div>
      )}
      <InboxActions thread={t} current={current} onClose={onClose} onPanel={setPanel} />
      {viewing && <ImageViewer {...viewing} onClose={() => setViewing(null)} />}
    </Sheet>
  );
}
