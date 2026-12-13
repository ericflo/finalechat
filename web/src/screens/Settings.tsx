import { useEffect, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { Avatar, ConfirmSheet, Link, Sheet, Snippet, Toggle } from "../components/Common";
import { IconAlert, IconBell, IconBook, IconChevron, IconInbox, IconLogout, IconPhone, IconSettings, IconTerminal, IconTrash, IconUser } from "../components/Icons";
import { NotificationDevices } from "../components/NotificationDevices";
import { AppearancePicker } from "../components/AppearancePicker";
import { TopBar } from "../components/TopBar";
import { getPushState, isIOS, isStandalone, subscribeToPush, unsubscribeFromPush, type PushState } from "../lib/push";
import { navigate } from "../lib/router";
import { accountDeleted, setUser, signOut, toast, updatePreference, usePreference, useStore } from "../lib/store";
import { relativeTime } from "../lib/time";
import type { Me, MessengerStatus } from "../lib/types";
import { ConnectorsCard } from "./Connectors";

import "./settings.css";

const sections = [
  { id: "general", label: "General", icon: IconSettings },
  { id: "agents", label: "Agents", icon: IconTerminal },
  { id: "account", label: "Account", icon: IconUser },
  { id: "help", label: "Help", icon: IconBook },
];

export function SettingsScreen({ search }: { search: URLSearchParams }) {
  const user = useStore(s => s.user);
  const connector = search.get("connector");
  const requested = connector ? "agents" : search.get("section");
  const active = sections.find(s => s.id === requested)?.id ?? "general";
  if (!user) return null;

  return (
    <div className="page settings-page">
      <TopBar title="Settings" backTo="/" />
      <main className="page-body settings-layout">
        <nav aria-label="Settings sections">
          {sections.map(({ id, label, icon: Icon }) => {
            const href = id === "general" ? "/settings" : "/settings?section=" + id;
            return (
              <a key={id} href={href} aria-current={active === id ? "page" : undefined} onClick={event => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                // Switching sections should leave Back pointed at the inbox.
                navigate(href, { replace: true, transition: false });
                window.scrollTo(0, 0);
              }}>
                <Icon aria-hidden />{label}
              </a>
            );
          })}
        </nav>
        <div className="settings-content">
          {active === "general" && <GeneralSettings />}
          {active === "agents" && <AgentSettings connector={connector} />}
          {active === "account" && (
            <>
              <h2 className="section-title">Account</h2>
              <div className="account-identity">
                <Avatar name={user.display_name || user.email} />
                <div>
                  <strong>{user.display_name || "Signed in"}</strong>
                  <p>{user.email}</p>
                </div>
                <button type="button" className="btn small" onClick={() =>
                  signOut().then(ok => ok && navigate("/login", { replace: true }))
                }><IconLogout aria-hidden />Sign out</button>
              </div>
              <AccountCard />
            </>
          )}
          {active === "help" && <HelpSettings />}
        </div>
      </main>
    </div>
  );
}

function AgentSettings({ connector }: { connector: string | null }) {
  const setup = (
    <>
      <h2 className="section-title">Agent setup</h2>
      <div className="card settings-list">
        <Link href="/settings/agents" className="setting link">
          <div>
            <div className="label"><IconTerminal aria-hidden />Connect an agent</div>
            <div className="desc">Create or manage tokens and set up the CLI, hooks or MCP.</div>
          </div>
          <IconChevron className="chev" />
        </Link>
        <Link href="/api/" className="setting link">
          <div>
            <div className="label"><IconBook aria-hidden />API reference</div>
            <div className="desc">Build an integration for your own agent.</div>
          </div>
          <IconChevron className="chev" />
        </Link>
      </div>
    </>
  );
  return (
    <>
      {!connector && setup}
      <ConnectorsCard target={connector} />
      {connector && setup}
    </>
  );
}

function HelpSettings() {
  const version = useStore(s => s.version);
  return (
    <>
      <h2 className="section-title">Getting started</h2>
      <div className="card settings-list">
        <Link href="/homepage#sample" className="setting link">
          <div className="label"><IconInbox aria-hidden />Try the sample inbox</div>
          <IconChevron className="chev" />
        </Link>
        <Link href="/agents" className="setting link">
          <div className="label"><IconTerminal aria-hidden />Agent guide</div>
          <IconChevron className="chev" />
        </Link>
        <Link href="/api/" className="setting link">
          <div className="label"><IconBook aria-hidden />API reference</div>
          <IconChevron className="chev" />
        </Link>
        {!isStandalone() && (
          <div className="setting">
            <div>
              <div className="label"><IconPhone aria-hidden />Install Finalechat</div>
              <p className="desc">{isIOS()
                ? "In Safari, tap Share → Add to Home Screen. Open Finalechat from there to enable notifications."
                : "Open your browser menu and choose Install app or Add to Home Screen if available."}</p>
            </div>
          </div>
        )}
      </div>
      <h2 className="section-title">About</h2>
      <div className="card settings-list">
        <Link href="/terms" className="setting link"><div className="label">Terms of Service</div><IconChevron className="chev" /></Link>
        <Link href="/privacy" className="setting link"><div className="label">Privacy Policy</div><IconChevron className="chev" /></Link>
        <div className="setting">
          <div>
            <div className="label">Finalechat</div>
            <div className="desc">Version {version || "dev"}</div>
          </div>
        </div>
      </div>
    </>
  );
}

function notificationHint(enabled: boolean, push: PushState | null) {
  if (!enabled) return "Notifications aren’t configured on this server.";
  if (isIOS() && !isStandalone()) return "In Safari, tap Share → Add to Home Screen. Open Finalechat from there to enable notifications.";
  switch (push) {
    case null: return "Checking notifications…";
    case "unavailable": return "Couldn’t check notifications on this device.";
    case "unsupported": return "This browser does not support Web Push.";
    case "insecure": return "Notifications need HTTPS.";
    case "denied": return "Blocked for this site. Allow notifications in your browser or system settings, then try again.";
    case "subscribed": return "Notifications are on for this device.";
    default: return "Get notifications even when Finalechat is closed.";
  }
}

// The highlight moves from the terminal to the phone when remote mode is on.
function ReplyDevices({ remote }: { remote: boolean }) {
  return (
    <svg className="reply-devices" viewBox="0 0 72 60" aria-hidden>
      <g className="reply-terminal" transform="rotate(-6 28 26)">
        <rect x="3" y="7" width="50" height="37" rx="7" />
        <g fill="var(--surface)">
          <circle cx="10" cy="13" r="1.3" /><circle cx="15" cy="13" r="1.3" /><circle cx="20" cy="13" r="1.3" />
        </g>
        <path d="m13 23 5 5-5 5m9 0h8" fill="none" stroke="white" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <g className="reply-phone" transform="rotate(6 53 35)">
        <rect x="39" y="13" width="29" height="44" rx="7" stroke="var(--surface)" strokeWidth="2.5" />
        <path d="M48 26h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7l-4 3v-3a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z" fill="white" />
        <path d="M50 51h7" stroke="white" strokeWidth="2" strokeLinecap="round" />
      </g>
      {remote && <circle cx="64" cy="14" r="5" fill="var(--green)" stroke="var(--surface)" strokeWidth="2" />}
    </svg>
  );
}

function AccountPreference({ field }: { field: "remote_mode" | "notify_all_messages" }) {
  const { on, saving, error } = usePreference(field);
  const remote = field === "remote_mode";
  const label = remote ? "Remote mode" : "Notify for every message";
  const description = remote
    ? on ? "Claude Code and Antigravity can wait for your replies here." : "Let Claude Code and Antigravity wait for replies in Finalechat."
    : on ? "All agent messages can notify you." : "Only questions and important messages can notify you.";
  const change = () => {
    // The store keeps a failed write alongside its switch until it is retried.
    void updatePreference(field, !on).catch(() => {});
  };
  return (
    <div className={`setting preference${remote ? " replies" : ""}${on ? " enabled" : ""}`} aria-busy={saving}>
      <div className="preference-copy">
        {remote && <ReplyDevices remote={on} />}
        <div>
          <div className="label">{label}</div>
          <div className="desc">{description}</div>
          {saving && <div className="preference-saving" role="status">Saving…</div>}
        </div>
      </div>
      <Toggle on={on} disabled={saving} onChange={change} label={label} />
      {error && (
        <div className="preference-error" role="alert">
          <IconAlert aria-hidden /><span>{error}</span>
          <button type="button" className="btn small" onClick={change}>Retry</button>
        </div>
      )}
    </div>
  );
}

function GeneralSettings() {
  const pushEnabled = useStore((s) => s.pushEnabled);
  const [changing, setChanging] = useState(false);
  const [push, setPush] = useState<PushState | null>(null);

  useEffect(() => {
    void getPushState().then(setPush);
  }, []);

  const enable = async () => {
    setChanging(true);
    try {
      const st = await subscribeToPush();
      setPush(st);
      if (st === "subscribed") toast("Notifications on", "success");
      else if (st === "denied") toast("Notifications are blocked for this site. Allow them in your browser or system settings.", "error");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not enable notifications", "error");
    } finally {
      setChanging(false);
    }
  };
  const disable = async () => {
    setChanging(true);
    try {
      const state = await unsubscribeFromPush();
      setPush(state);
      if (state === "unsubscribed") toast("Notifications off on this device");
    } catch {
      toast("Could not turn off notifications. Please try again.", "error");
    } finally {
      setChanging(false);
    }
  };

  return (
    <>
      <AppearancePicker />
      <h2 className="section-title">Notifications</h2>
      <div className="card settings-list">
        <div className="setting">
          <div>
            <div className="label"><IconBell aria-hidden />Push on this device</div>
            <div className="desc">{notificationHint(pushEnabled, push)}</div>
          </div>
          <div>
            {pushEnabled && push === "unavailable" ? (
              <button type="button" className="btn small" onClick={() => {
                setPush(null);
                void getPushState().then(setPush);
              }}>Retry</button>
            ) : push === "subscribed" ? (
              <Toggle on disabled={changing} onChange={disable} label="Push notifications" />
            ) : (
              <Toggle on={false} disabled={changing || !pushEnabled || (isIOS() && !isStandalone()) || push === "unsupported" || push === "denied" || push === "insecure" || push === null} onChange={enable} label="Push notifications" />
            )}
          </div>
        </div>
        <AccountPreference field="notify_all_messages" />
      </div>

      {pushEnabled && <NotificationDevices push={push} changing={changing} onDisable={disable} />}

      <h2 className="section-title">Agent replies</h2>
      <div className="card settings-list">
        <AccountPreference field="remote_mode" />
      </div>

      <MessengerCard />
    </>
  );
}

/** Links a Facebook Messenger chat, for when Messenger is the only app
 * that works (in-flight messaging passes). Hidden when the server has no
 * connector configured. */
function MessengerCard() {
  const [status, setStatus] = useState<MessengerStatus | null>(null);
  const [code, setCode] = useState<{ code: string; expires_at: string; page_url: string } | null>(null);
  const [unlinking, setUnlinking] = useState(false);
  const linked = status?.link != null;
  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .messenger()
        .then((s) => alive && setStatus(s))
        .catch(() => alive && setStatus((cur) => cur ?? { enabled: false, link: null }));
    void load();
    // While a code is on screen, notice the moment it is used.
    if (!code) return () => {
      alive = false;
    };
    const timer = window.setInterval(() => void load(), 3000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [code]);
  useEffect(() => {
    if (linked && code) {
      setCode(null);
      toast("Messenger linked", "success");
    }
  }, [linked, code]);
  if (!status?.enabled) return null;

  const getCode = async () => {
    try {
      setCode(await api.messengerCode());
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not create a code", "error");
    }
  };
  const unlink = async () => {
    try {
      await api.messengerUnlink();
      setStatus({ ...status, link: null });
      toast("Messenger unlinked");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not unlink", "error");
    }
  };
  const link = status.link;
  return (
    <>
      <h2 className="section-title">Messenger</h2>
      <div className="card settings-list">
        {link ? (
          <>
            <div className="setting">
              <div>
                <div className="label">{link.paused_at ? "Linked · paused" : "Linked"}</div>
                <div className="desc">
                  {link.paused_at
                    ? `Paused ${relativeTime(link.paused_at)}: agent messages stay here. Send /resume in Messenger to turn it back on.`
                    : link.window_closed_at
                    ? "Paused: Messenger lets the Page write only within 24 hours of your last message there. Send it anything to resume."
                    : `Agent messages and questions arrive in Messenger. Last message from you ${relativeTime(link.last_inbound_at)}.`}
                  {link.important_only && " Only questions and important messages (send /loud for everything)."}
                </div>
              </div>
              <button type="button" className="btn small" onClick={() => setUnlinking(true)}>
                Unlink
              </button>
            </div>
            {status.page_url && (
              <a href={status.page_url} className="setting link" target="_blank" rel="noreferrer">
                <div>
                  <div className="label">Open in Messenger</div>
                  <div className="desc">Send /help there for the commands.</div>
                </div>
                <IconChevron className="chev" />
              </a>
            )}
          </>
        ) : code ? (
          <div className="setting stack">
            <div className="label">Send this to the Page in Messenger</div>
            <Snippet code={`link ${code.code}`} />
            <div className="desc">
              The code works once and expires {relativeTime(code.expires_at)}. This page updates when the chat is linked.
            </div>
            <a href={code.page_url} className="btn primary" target="_blank" rel="noreferrer" style={{ alignSelf: "flex-start" }}>
              Open in Messenger
            </a>
          </div>
        ) : (
          <div className="setting">
            <div>
              <div className="label">Facebook Messenger</div>
              <div className="desc">Read and answer your agents in Messenger, even on a messaging-only connection.</div>
            </div>
            <button type="button" className="btn small" onClick={getCode}>
              Link
            </button>
          </div>
        )}
      </div>
      {unlinking && (
        <ConfirmSheet
          title="Unlink Messenger?"
          body="Agent messages stop arriving in Messenger, and what you write there is no longer read."
          confirmLabel="Unlink"
          danger
          onConfirm={unlink}
          onClose={() => setUnlinking(false)}
        />
      )}
    </>
  );
}

function AccountCard() {
  const user = useStore((s) => s.user);
  const attachmentsEnabled = useStore((s) => s.attachmentsEnabled);
  const [name, setName] = useState(user ? user.display_name : "");
  const [changing, setChanging] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [storage, setStorage] = useState<Me["storage"] | null>(null);
  useEffect(() => {
    if (!attachmentsEnabled) return;
    api
      .me()
      .then((me) => setStorage(me.storage ?? null))
      .catch(() => setStorage(null));
  }, [attachmentsEnabled]);
  if (!user) return null;

  const saveName = async () => {
    if (name.trim() === user.display_name) return;
    try {
      const r = await api.updateMe({ display_name: name.trim() });
      setUser(r.user);
      toast("Saved", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", "error");
    }
  };

  return (
    <>
      <div className="card settings-list">
        <div className="setting stack">
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="display-name">Your name</label>
            <input id="display-name" value={name} maxLength={80} onChange={e => setName(e.target.value)} onBlur={saveName}
              onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); }} />
          </div>
        </div>
        <button type="button" className="setting link" onClick={() => setChanging(true)}>
          <div className="label">Change password</div>
          <IconChevron className="chev" />
        </button>
        {storage && <AttachmentUsage storage={storage} />}
      </div>
      <div className="account-delete">
        <button type="button" className="btn danger small" aria-describedby="delete-warning" onClick={() => setDeleting(true)}>
          <IconTrash aria-hidden />Delete account
        </button>
        <p id="delete-warning">Permanently removes your threads, messages, attachments, archives, tokens and devices.</p>
      </div>
      {changing && <PasswordSheet onClose={() => setChanging(false)} />}
      {deleting && <DeleteAccountSheet onClose={() => setDeleting(false)} />}
    </>
  );
}

function AttachmentUsage({ storage }: { storage: NonNullable<Me["storage"]> }) {
  const { attachment_bytes: used, attachment_quota_bytes: quota } = storage;
  const summary = quota > 0 ? `${formatBytes(used)} of ${formatBytes(quota)}` : `${formatBytes(used)} used`;
  return (
    <div className="setting stack">
      <div>
        <div className="storage-label">
          <div className="label" id="storage-label">Attachment storage</div>
          <span>{summary}</span>
        </div>
        {quota > 0 && (
          <div role="meter" aria-labelledby="storage-label" aria-valuetext={summary} aria-valuenow={Math.min(used, quota)}
            aria-valuemin={0} aria-valuemax={quota} className={`usage-bar${used >= quota * 0.9 ? " near-limit" : ""}`}>
            <div style={{ width: Math.min(100, used * 100 / quota) + "%" }} />
          </div>
        )}
        <p className="desc">Delete messages or threads with attachments to free up space.</p>
      </div>
    </div>
  );
}

function formatBytes(n: number): string {
  if (n >= 1 << 30) return `${(n / (1 << 30)).toFixed(n >= 10 * (1 << 30) ? 0 : 1)} GB`;
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(n >= 10 * (1 << 20) ? 0 : 1)} MB`;
  if (n >= 1 << 10) return `${Math.round(n / (1 << 10))} KB`;
  return `${n} bytes`;
}

function DeleteAccountSheet({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.deleteMe(password);
      await accountDeleted();
      toast("Your account has been deleted.");
      navigate("/login", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the account");
      setBusy(false);
    }
  };
  return (
    <Sheet onClose={onClose}>
      <form onSubmit={submit} style={{ padding: "4px 6px" }}>
        <h2 style={{ fontSize: 18, marginBottom: 12 }}>Delete your account</h2>
        <p style={{ marginBottom: 12 }}>This deletes every thread, message, attachment, archive, token and device on this account. There is no undo.</p>
        {error && <div className="form-error">{error}</div>}
        <div className="field">
          <label htmlFor="delete-password">Your password</label>
          <input id="delete-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn danger" disabled={busy}>
            Delete account
          </button>
        </div>
      </form>
    </Sheet>
  );
}

function PasswordSheet({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.updateMe({ current_password: current, new_password: next });
      toast("Password changed", "success");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change password");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet onClose={onClose}>
      <form onSubmit={submit} style={{ padding: "4px 6px" }}>
        <h2 style={{ fontSize: 18, marginBottom: 12 }}>Change password</h2>
        {error && <div className="form-error">{error}</div>}
        <div className="field">
          <label htmlFor="pw-current">Current password</label>
          <input id="pw-current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="pw-next">New password</label>
          <input id="pw-next" type="password" autoComplete="new-password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} />
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            Save
          </button>
        </div>
      </form>
    </Sheet>
  );
}
