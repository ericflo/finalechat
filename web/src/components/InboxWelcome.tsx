import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { getPushState, isIOS, isStandalone, subscribeToPush, type PushState } from "../lib/push";
import { toast, useStore } from "../lib/store";
import { InstallApp } from "./InstallApp";
import { CopyButton, Link } from "./Common";
import { IconBell, IconClose, IconPhone, IconPlus, IconTerminal } from "./Icons";
import "./inbox-welcome.css";

const testMessage = 'finalechat say -t ext:quickstart "Hello, inbox"';

/** Only the empty inbox needs to check whether a token exists. A token
 * alone doesn't tell us that a working integration has sent a message. */
export function InboxWelcome({ start }: { start?: string }) {
  const [status, setStatus] = useState<"loading" | "failed" | "token" | "new">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (start) return;
    let active = true;
    api.listTokens().then(
      ({ tokens }) => { if (active) setStatus(tokens.length ? "token" : "new"); },
      () => { if (active) setStatus("failed"); },
    );
    return () => { active = false; };
  }, [attempt, start]);

  if (!start && status === "loading") return <div className="skeleton welcome-loading" aria-label="Checking setup" />;
  return (
    <div className="card inbox-welcome">
      <WelcomeArt />
      <div className="welcome-body">
        {start ? (
          <>
            <h2>Start a conversation</h2>
            <p>Your computer is online. Give your agent a task and follow its progress here.</p>
            <Link href={start} className="btn primary"><IconPlus aria-hidden />New session</Link>
          </>
        ) : status === "failed" ? (
          <>
            <h2>No threads yet</h2>
            <p>We couldn’t check your agent tokens.</p>
            <button type="button" className="btn" onClick={() => {
              setStatus("loading");
              setAttempt(n => n + 1);
            }}>Check again</button>
          </>
        ) : status === "token" ? (
          <>
            <h2>Send a test message</h2>
            <p>After signing in with the CLI, run this in your terminal. The message will appear here.</p>
            <div className="welcome-command">
              <code>{testMessage}</code>
              <CopyButton text={testMessage} className="icon-btn" label="Copy test command" />
            </div>
            <Link href="/settings/agents?from=inbox" className="welcome-guide">View setup instructions →</Link>
          </>
        ) : (
          <>
            <h2>Get your first message</h2>
            <p>Connect Claude Code, Codex or Antigravity to follow progress and answer questions here.</p>
            <div className="welcome-actions">
              <Link href="/settings/agents?from=inbox" className="btn primary"><IconTerminal aria-hidden />Connect an agent</Link>
              <Link href="/homepage#sample" className="btn ghost">Try the sample inbox</Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Keep the preference of anyone who already hid the original setup card.
const dismissedKey = "fc.setup.dismissed";

function isDismissed() {
  try {
    return localStorage.getItem(dismissedKey) === "1";
  } catch {
    return false;
  }
}

/** Optional, below the conversations. Never request permission on load. */
export function DeviceTip() {
  const allMessages = useStore(s => s.settings.notify_all_messages);
  const enabled = useStore(s => s.pushEnabled);
  const [dismissed, setDismissed] = useState(isDismissed);
  const [push, setPush] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const install = isIOS() && !isStandalone();
  useEffect(() => {
    if (!enabled || dismissed || install) return;
    let active = true;
    void getPushState().then(state => { if (active) setPush(state); });
    return () => { active = false; };
  }, [enabled, dismissed, install]);

  if (!enabled || dismissed || (!install && push !== "prompt" && push !== "unsubscribed")) return null;
  const enable = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const state = await subscribeToPush();
      setPush(state);
      if (state === "subscribed") toast("Notifications on", "success");
      if (state === "denied") toast("Notifications are blocked. Allow them in your browser settings to try again.", "error");
      if (state === "unavailable") toast("Couldn’t connect to notifications. Try again in Settings.", "error");
    } catch {
      toast("Couldn’t turn on notifications. Please try again.", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside className="inbox-tip" aria-label="Notifications">
      {install ? <IconPhone aria-hidden /> : <IconBell aria-hidden />}
      <div>
        <h3>{install ? "Get notifications on this device" : "Get notified when an agent needs you"}</h3>
        <p>{install ? "Choose Add to Home Screen in Safari, then open Finalechat from there." : allMessages ? "Your settings include every new message." : "Questions and important messages only."}</p>
      </div>
      {install ? <InstallApp placement="guide" /> : <button type="button" className="btn small" disabled={busy} onClick={enable}>{busy ? "Enabling…" : "Enable"}</button>}
      <button type="button" className="icon-btn" aria-label="Hide notification tip" onClick={() => {
        setDismissed(true);
        try { localStorage.setItem(dismissedKey, "1"); } catch { /* This visit only. */ }
      }}><IconClose aria-hidden /></button>
    </aside>
  );
}

function WelcomeArt() {
  return (
    <svg className="welcome-art" viewBox="0 0 206 145" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="102" cy="131" rx="76" ry="6" fill="var(--accent-soft)" />
      <g transform="rotate(-8 84 72)">
        <rect x="25" y="23" width="117" height="89" rx="14" fill="#7e77dd" />
        <rect x="25" y="19" width="117" height="89" rx="14" fill="#262440" stroke="#928cf7" strokeWidth="2" />
        <path d="M26 42h115" stroke="#544d82" />
        <circle cx="39" cy="31" r="3" fill="#ff9695" />
        <circle cx="49" cy="31" r="3" fill="#ffd37f" />
        <circle cx="59" cy="31" r="3" fill="#81d5a9" />
        <path d="m43 58 9 8-9 8m17 1h12" stroke="#e0ddff" strokeWidth="4" />
        <path d="M42 89h38" stroke="#554f81" strokeWidth="4" />
      </g>
      <g className="welcome-bubble">
        <path d="M101 59h62q15 0 15 15v29q0 15-15 15h-37l-23 12v-12q-17 0-17-15V74q0-15 15-15Z" fill="#453baf" />
        <path d="M101 55h62q15 0 15 15v29q0 15-15 15h-37l-23 12v-12q-17 0-17-15V70q0-15 15-15Z" fill="#6357ee" stroke="#9c97ff" strokeWidth="2" />
        <path d="M104 78h50m-50 15h32" stroke="white" strokeWidth="6" />
        <circle cx="172" cy="58" r="13" fill="#ffbf51" stroke="var(--surface)" strokeWidth="4" />
      </g>
      <path d="m165 19 2 7 7 2-7 2-2 7-2-7-7-2 7-2Z" fill="#f8b434" stroke="#f8b434" strokeWidth="2" />
      <path d="m11 87 2 6 6 2-6 2-2 6-2-6-6-2 6-2Z" fill="#978fff" />
      <circle cx="196" cy="84" r="3" fill="#978fff" />
    </svg>
  );
}
