import { useLayoutEffect, useState } from "react";
import { threadTitle } from "../lib/inbox";
import { deleteThread, toast } from "../lib/store";
import type { Thread } from "../lib/types";
import { Avatar, ConfirmSheet, Link, Sheet } from "./Common";
import { IconChevron, IconClose } from "./Icons";
import { RenameSheet } from "./ThreadDetails";
import { InboxActions, restoreRowFocus } from "./ThreadEntry";
import { PreviewContent } from "./ThreadPreview";

type Props = {
  thread: Thread;
  onClose: () => void;
  onOpen: () => void;
  anchor?: HTMLElement;
  current?: boolean;
};

export function ThreadRowActions({ thread: t, onClose, onOpen, anchor, current }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [panel, setPanel] = useState<"actions" | "edit" | "delete">("actions");
  const title = threadTitle(t);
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
        <button type="button" className="icon-btn" aria-label="Close thread actions" onClick={onClose}><IconClose /></button>
      </div>
      {expanded && (
        <div className="thread-preview inline-preview" role="region" aria-label="Thread preview">
          <PreviewContent thread={t} />
          <Link href={`/t/${t.id}`} onClick={onOpen}>Open thread <IconChevron aria-hidden /></Link>
        </div>
      )}
      <InboxActions thread={t} current={current} onClose={onClose} onPanel={setPanel} />
    </Sheet>
  );
}
