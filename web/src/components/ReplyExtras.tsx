import { useMemo, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { removeUploads, upload, type PendingUpload } from "../lib/uploads";
import { quotedImage } from "../lib/messageQuote";
import { useStore } from "../lib/store";
import { ImageDetail } from "./ImageDetail";
import { UploadTray } from "./Attachments";
import { Sheet } from "./Common";
import { IconAlert, IconAttach, IconChevron, IconClose, IconEdit, IconReply } from "./Icons";
import "./reply-extras.css";

type Props = {
  threadId: string;
  quote: string;
  replyTo?: string;
  uploads: PendingUpload[];
  onOpen?: () => void;
  onEdit: () => void;
  onRemove: () => void;
};

// Short viewports get one summary row. Keep the actual quote and upload
// controls in one place so rotating the device never duplicates controls
// or interrupts a retry. Mount the sheet outside the sticky composer so
// it can cover the header and stay fixed to the viewport.
export function ReplyExtras({ threadId, quote, replyTo, uploads, onOpen, onEdit, onRemove }: Props) {
  const [open, setOpen] = useState(false);
  // Only enhance a quote whose source is already in this thread. A
  // restored draft must not request missing history just for a preview.
  const original = useStore(s => replyTo && quote.startsWith("Image ")
    ? s.messages[threadId]?.find(m => m.id === replyTo && m.sender === "agent" && !m.deleted)
    : undefined);
  const image = useMemo(() => original?.attachments ? quotedImage(quote, original.attachments) : undefined,
    [original, quote]);
  const spot = image?.point ? `${image.point.x}, ${image.point.y} px` : "";
  const failed = uploads.some(u => u.error);
  const uploading = uploads.some(u => !u.attachment && !u.error);
  // Choose the layout in the same render as the contents. WebKit can
  // otherwise lay out a newly inserted quote above the file for a frame.
  const paired = !!quote && uploads.length === 1 && !failed;
  const files = uploads.length === 1 ? uploads[0]!.file.name : `${uploads.length} files`;
  const actOnQuote = (change: () => void) => {
    // Let the sheet restore focus before opening the original or editor. Keep both
    // inside the tap so mobile browsers can show the keyboard.
    if (open) flushSync(() => setOpen(false));
    change();
  };
  const details = (
    <>
      {quote && (
        <div className="reply-preview" role="group" aria-label="Quoted message">
          {!image && <IconReply aria-hidden />}
          <span id="quoted-text" role="status">
            {onOpen ? (
              <button type="button" className="reply-original" aria-haspopup="dialog" title={image ? quote : "View original message"}
                aria-label={`View original message — ${quote}`}
                onMouseDown={e => {
                  if (document.activeElement?.matches(".composer textarea")) e.preventDefault();
                }}
                onClick={() => actOnQuote(onOpen)}>
                {image ? (
                  <>
                    <ImageDetail key={image.item.id} item={image.item} point={image.point} />
                    <span className="reply-image-label">
                      <bdi>{image.item.filename}</bdi>
                      <span>{image.items.length > 1 ? `${image.index + 1} / ${image.items.length}` : "Image"}{spot && ` · ${spot}`}</span>
                    </span>
                  </>
                ) : <bdi>{quote}</bdi>}
                <IconChevron aria-hidden />
              </button>
            ) : <bdi>{quote}</bdi>}
          </span>
          <button type="button" aria-label="Edit quote" title="Edit quote" onClick={() => actOnQuote(onEdit)}>
            <IconEdit aria-hidden />
          </button>
          <button type="button" aria-label="Remove quote" title="Remove quote" onClick={() => actOnQuote(onRemove)}>
            <IconClose aria-hidden />
          </button>
        </div>
      )}
      <UploadTray threadId={threadId} items={uploads} onRemove={key => removeUploads(threadId, new Set([key]))}
        onRetry={key => void upload(threadId, key)} />
    </>
  );
  const fileStatus = failed ? "Upload failed" : uploading ? "Uploading…" : files;
  return (
    <>
      <button type="button" className={`extras-summary${failed ? " failed" : ""}`} aria-haspopup="dialog"
        aria-label={["Reply details", quote, uploads.length && fileStatus].filter(Boolean).join(", ")}
        onClick={() => setOpen(true)}>
        {quote && <span><IconReply aria-hidden /><bdi>{image && spot ? `${spot} · ${image.item.filename}` : quote}</bdi></span>}
        {uploads.length > 0 && (
          <span data-files={quote && !uploading && !failed ? uploads.length : undefined}>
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
      ) : <div className="extras-inline" data-paired={paired || undefined}>{details}</div>}
    </>
  );
}
