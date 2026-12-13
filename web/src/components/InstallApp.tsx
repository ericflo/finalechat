import { useState } from "react";
import { createPortal } from "react-dom";
import { requestInstall, useInstallStatus } from "../lib/install";
import { isIOS, isStandalone } from "../lib/push";
import { useStore } from "../lib/store";
import { Sheet } from "./Common";
import { IconBell, IconCheck, IconChevron, IconClose, IconDownload, IconPhone, IconPlus, IconShare } from "./Icons";
import "./install-app.css";

type Placement = "help" | "general" | "guide" | "footer";

export function InstallApp({ placement }: { placement: Placement }) {
  const [open, setOpen] = useState(false);
  const status = useInstallStatus();
  if (isStandalone() || (placement === "general" && status === "manual")) return null;

  const offered = status === "available";
  const done = status === "installed" || status === "accepted";
  const busy = status === "prompting";
  const row = placement === "help" || placement === "general";
  const style = row ? "setting link install-setting" + (placement === "general" ? " card install-card" : "")
    : placement === "footer" ? "install-footer" : "btn small";
  const action = offered ? "Install app" : busy ? "Installing…" : status === "installed" ? "App installed"
    : status === "accepted" ? "Install requested" : "How to install";
  const hint = {
    manual: isIOS() ? "Add to Home Screen in Safari." : "See how to install from your browser.",
    available: "Open your inbox directly from this device.",
    prompting: "Waiting for your browser…",
    accepted: "Installation requested.",
    dismissed: "Installation cancelled. View the manual steps.",
    failed: "Couldn’t open the installer. View the manual steps.",
    installed: "Finalechat is installed on this device.",
  }[status];

  return (
    <>
      <button type="button" className={style}
        aria-haspopup={!offered && !done && !busy ? "dialog" : undefined} disabled={busy || done}
        onClick={event => {
          if (offered) void requestInstall();
          else {
            event.currentTarget.focus({ preventScroll: true });
            setOpen(true);
          }
        }}>
        {row ? (
          <>
            <span>
              <span className="label"><IconPhone aria-hidden />Install Finalechat</span>
              <span className="desc" role="status">{hint}</span>
            </span>
            {done ? <IconCheck aria-hidden /> : offered ? <IconDownload aria-hidden /> : <IconChevron className="chev" aria-hidden />}
          </>
        ) : action}
      </button>
      {open && createPortal(<InstallSteps onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function InstallSteps({ onClose }: { onClose: () => void }) {
  const apple = isIOS();
  const push = useStore(s => s.pushEnabled);
  return (
    <Sheet className="install-app" label="Install Finalechat" onClose={onClose}>
      <div className="sheet-title">
        <img src="/icons/icon-192.png" alt="" width="44" height="44" />
        Install Finalechat
        <button type="button" className="icon-btn" aria-label="Close install guide" onClick={onClose}><IconClose /></button>
      </div>
      <ol>
        {apple ? (
          <>
            <li><IconShare aria-hidden /><div><strong>Open Share in Safari</strong>
              <p>Tap the share icon in the toolbar or find Share in the More menu.</p></div></li>
            <li><IconPlus aria-hidden /><div><strong>Add to Home Screen</strong>
              <p>Scroll through the actions. Select <b>Add to Home Screen</b>. Enable <b>Open as Web App</b> if shown, then tap <b>Add</b>.</p></div></li>
          </>
        ) : (
          <>
            <li><IconDownload aria-hidden /><div><strong>Open the browser menu</strong>
              <p>Look for Install app or Add to Home Screen. You may also see an install icon in the address bar.</p></div></li>
            <li><IconCheck aria-hidden /><div><strong>Confirm installation</strong>
              <p>If your browser has no install option, you can still use Finalechat in this tab.</p></div></li>
          </>
        )}
        <li>{push ? <IconBell aria-hidden /> : <IconPhone aria-hidden />}
          <div><strong>Open Finalechat</strong>
            <p>{push ? "Launch the app and sign in if needed. In Settings → General, enable Push on this device." : "Sign in if prompted to get back to your inbox."}</p>
          </div>
        </li>
      </ol>
      <button type="button" className="btn primary" onClick={onClose}>Got it</button>
    </Sheet>
  );
}
