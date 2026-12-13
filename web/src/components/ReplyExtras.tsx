import { useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { removeUploads, upload, type PendingUpload } from "../lib/uploads";
import { UploadTray } from "./Attachments";
import { Sheet } from "./Common";
import { IconAlert, IconAttach, IconChevron, IconClose, IconEdit, IconReply } from "./Icons";
import "./reply-extras.css";

type Props = {
  threadId: string;
  quote: string;
  uploads: PendingUpload[];
  onEdit: () => void;
  onRemove: () => void;
};

// Short viewports get one summary row. Keep the actual quote and upload
// controls in one place so rotating the device never duplicates controls
// or interrupts a retry. Mount the sheet outside the sticky composer so
// it can cover the header and stay fixed to the viewport.
export function ReplyExtras({ threadId, quote, uploads, onEdit, onRemove }: Props) {
  const [open, setOpen] = useState(false);
  const failed = uploads.some(u => u.error);
  const uploading = uploads.some(u => !u.attachment && !u.error);
  const files = uploads.length === 1 ? uploads[0]!.file.name : `${uploads.length} files`;
  const changeQuote = (change: () => void) => {
    // Let the sheet restore focus before the editor takes it. Keep both
    // inside the tap so mobile browsers can show the keyboard.
    if (open) flushSync(() => setOpen(false));
    change();
  };
  const details = (
    <>
      {quote && (
        <div className="reply-preview" role="group" aria-label="Quoted message">
          <IconReply aria-hidden />
          <span dir="auto" id="quoted-text" role="status">{quote}</span>
          <button type="button" aria-label="Edit quote" title="Edit quote" onClick={() => changeQuote(onEdit)}>
            <IconEdit aria-hidden />
          </button>
          <button type="button" aria-label="Remove quote" title="Remove quote" onClick={() => changeQuote(onRemove)}>
            <IconClose aria-hidden />
          </button>
        </div>
      )}
      <UploadTray items={uploads} onRemove={key => removeUploads(threadId, new Set([key]))}
        onRetry={key => void upload(threadId, key)} />
    </>
  );
  const fileStatus = failed ? "Upload failed" : uploading ? "Uploading…" : files;
  return (
    <>
      <button type="button" className={`extras-summary${failed ? " failed" : ""}`} aria-haspopup="dialog"
        aria-label={["Reply details", quote, uploads.length && fileStatus].filter(Boolean).join(", ")}
        onClick={() => setOpen(true)}>
        {quote && <span><IconReply aria-hidden /><bdi>{quote}</bdi></span>}
        {uploads.length > 0 && (
          <span>
            {failed ? <IconAlert aria-hidden /> : <IconAttach aria-hidden />}
            {failed ? <strong role="alert">{fileStatus}</strong> : <bdi>{fileStatus}</bdi>}
          </span>
        )}
        <IconChevron aria-hidden />
      </button>
      {open ? createPortal(
        <Sheet label="Reply details" className="reply-extras" onClose={() => setOpen(false)}>
          <div className="sheet-title">
            Reply details
            <button type="button" className="icon-btn" aria-label="Close reply details" onClick={() => setOpen(false)}><IconClose /></button>
          </div>
          {details}
        </Sheet>, document.body,
      ) : <div className="extras-inline">{details}</div>}
    </>
  );
}
