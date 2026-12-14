import { useState } from "react";
import type { ImagePoint } from "../lib/messageQuote";
import type { Attachment } from "../lib/types";
import "./image-detail.css";

// Use the same display copy as the viewer. A thumbnail can be cropped
// at the top of a long screenshot, which would place the ring incorrectly.
export function ImageDetail({ item, point }: { item: Attachment; point?: ImagePoint }) {
  const [src, setSrc] = useState(item.display_url ?? item.url);
  const { width, height } = item;
  const detail = point && width && height ? {
    "--ratio": width / height, "--size": Math.min(width, 1600) + "px",
    "--x": (point.x + .5) / width, "--y": (point.y + .5) / height,
  } as React.CSSProperties : undefined;
  return (
    <span className="quoted-image-window">
      <span className={detail ? "quoted-image-detail" : "quoted-image-fit"} style={detail}>
        <img src={src} loading="lazy" alt="" onError={() => setSrc(item.url)} />
        {detail && <span className="image-marker" />}
      </span>
    </span>
  );
}
