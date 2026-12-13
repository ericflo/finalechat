import { useState } from "react";
import { createPortal } from "react-dom";
import { renderSVG } from "uqr";
import { CopyButton, Sheet } from "./Common";
import { IconChevron, IconClose, IconQR } from "./Icons";
import "./device-link.css";

export function DeviceLink({ setup = false }: { setup?: boolean }) {
  const [open, setOpen] = useState(false);
  // A loopback address would point at the scanning device itself.
  const { hostname } = location;
  if (/(^|\.)localhost\.?$/.test(hostname) || /^127\.\d+\.\d+\.\d+$/.test(hostname)
    || hostname === "[::1]" || hostname === "0.0.0.0") return null;
  const title = setup ? "Open on phone" : "Open on another device";
  return (
    <>
      <button type="button" className={setup ? "setup-device" : "setting link"} aria-haspopup="dialog"
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          setOpen(true);
        }}>
        <span className="label"><IconQR aria-hidden />{title}</span>
        {!setup && <IconChevron className="chev" aria-hidden />}
      </button>
      {open && createPortal(<DeviceDialog title={title} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function DeviceDialog({ title, onClose }: { title: string; onClose: () => void }) {
  // Never encode the current path, query or fragment. These can contain
  // private thread links or setup details. Self-hosted instances keep their port.
  const address = location.origin + "/";
  const [image] = useState(() => {
    const svg = renderSVG(address, { border: 4, ecc: "M", blackColor: "#201e42" });
    return "data:image/svg+xml," + encodeURIComponent(svg);
  });
  return (
    <Sheet className="device-link" label={title} onClose={onClose}>
      <div className="sheet-title">
        {title}
        <button type="button" className="icon-btn" aria-label="Close QR code" onClick={onClose}><IconClose /></button>
      </div>
      <p>Scan with the other device’s camera, then sign in to Finalechat.</p>
      <img src={image} width="222" height="222" alt="QR code for the site address below" />
      <div className="device-address">
        <span>{address}</span>
        <CopyButton text={address} className="icon-btn" label="Copy site address" />
      </div>
      <p className="device-note">This code contains only the site address.</p>
    </Sheet>
  );
}
