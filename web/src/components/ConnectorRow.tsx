import { useEffect, useState } from "react";
import { controlAPI, providerName, scopeLabel, type Connector, type Grant, type SettingsResource } from "../lib/artifacts";
import { listedOnline } from "../lib/starters";
import { toast } from "../lib/store";
import { fullDateTime, relativeTime, serverNow, useNow } from "../lib/time";
import { Avatar, ConfirmSheet, Link } from "./Common";
import { IconChevron, IconFolder, IconSettings } from "./Icons";
import "./connector-row.css";

const operations: Record<string, string> = {
  "settings.apply": "Apply settings",
  "settings.refresh": "Refresh settings",
  "settings.undo": "Undo settings changes",
  "route.test": "Test routes",
  "bundle.save": "Save bundles",
  "bundle.delete": "Delete bundles",
  "prompt.set": "Set prompts",
  "prompt.reset": "Reset prompts",
  "connector.disable": "Disable the connection",
  "session.start": "Start sessions",
  "session.stop": "Stop sessions",
};

const classes: Record<string, string> = {
  preference: "Ordinary preferences",
  credential_reference: "Credential references",
  permissions: "Permissions and sandbox",
  executable: "Executable hooks and plugins",
  cost: "Paid provider calls",
  route: "Routing",
};

type Props = { connector: Connector; refresh: () => Promise<void>; compact: boolean; hidden: boolean };

export function ConnectorRow({ connector: c, refresh, compact, hidden }: Props) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = c.state === "pending";
  const now = useNow(15000);
  const online = listedOnline(c, now);
  const expired = pending && now >= Date.parse(c.expires_at);
  const status = pending ? expired ? "Expired" : "Pending" : online ? "Online" : "Offline";
  const remove = expired ? "Remove request" : pending ? "Reject pairing" : "Disconnect";
  const provider = providerName(c.provider);

  async function act(send: () => Promise<unknown>, success: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await send();
      toast(success, "success");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update the connection.");
    } finally {
      setBusy(false);
    }
  }

  const removeButton = (
    <button type="button" className="btn small connection-remove" disabled={busy} onClick={() => setConfirm(true)}>{remove}</button>
  );
  return (
    <article className="connector-row" id={`connector-${c.id}`} aria-label={c.name} hidden={hidden}>
      <div className="connection-heading">
        <Avatar name={c.name} small />
        <div>
          <h3>{c.name}</h3>
          <div className="connection-info">
            <span className={`connection-state ${status.toLowerCase()}`}>{status}</span>
            {!c.name.toLowerCase().includes(provider.toLowerCase()) && <span>{provider}</span>}
            {pending && !expired && <time dateTime={c.expires_at}>Expires {fullDateTime(c.expires_at)}</time>}
            {!pending && !online && c.last_seen_at && <time dateTime={c.last_seen_at}>Last seen {relativeTime(c.last_seen_at, now)}</time>}
          </div>
        </div>
      </div>

      {pending ? (
        <>
          {expired ? <p>Pairing expired. Start pairing again on your computer.</p> : (
            <PairingRequest requested={c.requested_grants} busy={busy} approve={grants => {
              if (serverNow() >= Date.parse(c.expires_at)) {
                setError("This request expired. Start pairing again on your computer.");
                return;
              }
              void act(() => controlAPI.approve(c.id, grants), "Agent connected");
            }} />
          )}
          {removeButton}
        </>
      ) : (
        <>
          <PublishedSettings connector={c} compact={compact} />
          <details className="connection-access">
            <summary>Access and connection</summary>
            {c.grants.map(grant => (
              <div className="connection-grant" key={grant.key}>
                <strong>{grant.label} · {scopeLabel[grant.scope] ?? grant.scope}</strong>
                <code>{grant.key}</code>
                <p>{[...grant.operations.map(op => operations[op] ?? op), ...(grant.classes ?? []).map(cl => classes[cl] ?? cl)].join(" · ")}</p>
              </div>
            ))}
            {removeButton}
          </details>
        </>
      )}
      {error && <p className="artifact-error" role="alert">{error}</p>}
      {confirm && (
        <ConfirmSheet
          title={`${remove} “${c.name}”?`}
          body={pending
            ? "This pairing link will stop working. You can start a new request on your computer."
            : "This agent will lose access to settings. Queued changes will be cancelled. Changes already in progress may still finish."}
          confirmLabel={remove}
          danger
          onClose={() => setConfirm(false)}
          onConfirm={() => void act(() => controlAPI.revoke(c.id), pending ? "Pairing request removed" : "Agent disconnected")}
        />
      )}
    </article>
  );
}

// On accounts with many hosts, only fetch full settings snapshots when
// requested. Keep the read state local to the connector, never the list index.
function PublishedSettings({ connector, compact }: { connector: Connector; compact: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [resources, setResources] = useState<SettingsResource[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const open = !compact || expanded;
  useEffect(() => {
    if (!open) return;
    let active = true;
    controlAPI.connector(connector.id).then(
      r => { if (active) { setResources(r.resources); setFailed(false); } },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [open, connector.id, connector.last_seen_at, attempt]);

  return (
    <div className="connection-resources">
      {compact && (
        <button type="button" className="btn small" aria-expanded={open} onClick={() => setExpanded(!open)}>
          <IconSettings aria-hidden />{open ? "Hide settings" : "Show settings"}
        </button>
      )}
      {open && (
        <>
          {failed && <p role="alert">Couldn’t refresh settings. <button type="button" className="btn small" onClick={() => {
            setFailed(false);
            setAttempt(n => n + 1);
          }}>Retry</button></p>}
          {!failed && !resources && <p role="status">Loading settings…</p>}
          {resources?.length === 0 && <p>No settings published yet.</p>}
          {resources?.map(resource => (
            <Link className="connection-resource" key={resource.id} href={`/settings/resources/${resource.id}`} aria-label={resource.label}>
              <IconFolder aria-hidden />
              <span>{resource.label}{resource.scope && <small>{scopeLabel[resource.scope] ?? resource.scope}</small>}</span>
              <IconChevron aria-hidden />
            </Link>
          ))}
        </>
      )}
    </div>
  );
}

function PairingRequest({ requested, busy, approve }: {
  requested: Grant[];
  busy: boolean;
  approve: (grants: Grant[]) => void;
}) {
  // Turning off a resource must not discard narrower permissions selected
  // within it. Toggling it back on should restore exactly those choices.
  const [excluded, setExcluded] = useState<string[]>([]);
  const [choices, setChoices] = useState<Grant[]>(() => requested.map(g => ({ ...g, classes: g.classes ?? [] })));
  const grants = choices.filter(g => !excluded.includes(g.key));
  const invalid = !grants.length || grants.some(g => !g.operations.length);
  const toggle = (key: string, kind: "operations" | "classes", value: string, checked: boolean) => {
    setChoices(old => old.map(g => g.key !== key ? g : {
      ...g, [kind]: checked ? [...g[kind], value] : g[kind].filter(v => v !== value),
    }));
  };

  return (
    <details className="connection-access pairing-options">
      <summary>Review requested access</summary>
      <p>Most agents connect automatically when they come online. For manual pairing, choose what this agent can do.</p>
      {requested.map(resource => {
        const grant = grants.find(g => g.key === resource.key);
        return (
          <fieldset key={resource.key} disabled={busy}>
            <legend>
              <label>
                <input type="checkbox" checked={!!grant} disabled={busy} onChange={e => {
                  const include = e.target.checked;
                  setExcluded(old => include ? old.filter(k => k !== resource.key) : [...old, resource.key]);
                }} />
                {resource.label}
              </label>
            </legend>
            <p>{scopeLabel[resource.scope] ?? resource.scope} · <code>{resource.key}</code></p>
            {grant && (["operations", "classes"] as const).map(kind => {
              const values = resource[kind] ?? [];
              const labels = kind === "operations" ? operations : classes;
              return values.length > 0 && (
                <div key={kind} className="grant-options">
                  <h4>{kind === "operations" ? "Actions" : "Access"}</h4>
                  {values.map(value => (
                    <label key={value}>
                      <input type="checkbox" checked={grant[kind].includes(value)} onChange={e => toggle(resource.key, kind, value, e.target.checked)} />
                      {labels[value] ?? value}
                    </label>
                  ))}
                </div>
              );
            })}
          </fieldset>
        );
      })}
      {invalid && <p role="status">Choose at least one resource and an action for each selected resource.</p>}
      <button type="button" className="btn primary" disabled={busy || invalid} onClick={() => approve(grants)}>Connect selected settings</button>
    </details>
  );
}
