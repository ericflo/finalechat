import { useState } from "react";
import { createPortal } from "react-dom";
import type { Attachment } from "../lib/types";
import { ImageViewer, humanSize } from "./Attachments";
import { FileName } from "./FileName";
import { IconDownload, IconFile, IconMaximize } from "./Icons";
import { canPreviewText, TextPreviewButton } from "./TextPreview";
import "./result-files.css";

function Thumbnail({ url }: { url?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="result-thumbnail">
      {url && !failed
        ? <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
        : <span>Open image</span>}
      <IconMaximize aria-hidden />
    </span>
  );
}

export function ResultFiles({ files, match }: { files: Attachment[]; match: RegExp | null }) {
  const [view, setView] = useState<{ items: Attachment[]; index: number } | null>(null);
  const images = files.filter(file => file.kind === "image");

  return (
    <div className="result-files">
      {images.map((file, index) => (
        <button key={file.id} type="button" className="result-image" aria-label={`Open ${file.filename}`}
          aria-haspopup="dialog" onClick={() => setView({ items: images, index })}>
          <Thumbnail url={file.thumb_url} />
          <FileName name={file.filename} match={match} compact={false} />
        </button>
      ))}
      {files.filter(file => file.kind !== "image").map(file => {
        const preview = canPreviewText(file);
        const content = <>
          <IconFile aria-hidden />
          <span>
            <FileName name={file.filename} match={match} compact={false} />
            <span className="att-meta">{preview ? "Preview" : "Download"} · {humanSize(file.size)}</span>
          </span>
        </>;
        return preview ? (
          <TextPreviewButton key={file.id} className="result-file" file={file}>{content}</TextPreviewButton>
        ) : (
          <a key={file.id} className="result-file" href={file.url} download={file.filename}
            target="_blank" rel="noopener" aria-label={`Download ${file.filename}`}>{content}<IconDownload aria-hidden /></a>
        );
      })}
      {view && createPortal(<ImageViewer {...view} onClose={() => setView(null)} />, document.body)}
    </div>
  );
}
