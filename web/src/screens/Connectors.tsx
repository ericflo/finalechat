import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "../components/Common";
import { GenericSettingsForm, SettingsControls, useSettingsResource } from "../components/IntegrationSettings";
import { IconClose, IconSearch } from "../components/Icons";
import { ConnectorRow } from "../components/ConnectorRow";
import { TopBar } from "../components/TopBar";
import { controlAPI, providerName, type Connector, type SettingsProposal } from "../lib/artifacts";

export function ConnectorsCard({ target }: { target?: string | null }) {
  const [connectors, setConnectors] = useState<Connector[] | null>(null);
  const [error, setError] = useState("");
  const request = useRef(0);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    try {
      const result = await controlAPI.connectors();
      if (request.current !== id) return;
      setConnectors(result.connectors.filter(c => c.state !== "revoked"));
      setError("");
    } catch (e) {
      if (request.current === id) setError(e instanceof Error ? e.message : "Couldn’t check connections.");
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 15000);
    return () => {
      request.current++;
      window.clearInterval(timer);
    };
  }, [refresh]);

  // A pairing URL is about one specific connector. Never substitute a
  // different machine when that request is expired or no longer available.
  const matches = target ? connectors?.filter(c => c.id === target) : connectors;
  const pending = target && matches?.[0]?.state === "pending";
  const compact = !target && ((matches?.length ?? 0) > 4 || !!query);
  const term = compact ? query.trim().toLowerCase() : "";
  const visible = new Set(matches?.filter(c => {
    if (!term) return true;
    const grants = c.state === "pending" ? c.requested_grants : c.grants;
    return [c.name, providerName(c.provider), c.provider, ...grants.map(g => g.label)]
      .some(label => label.toLowerCase().includes(term));
  }).map(c => c.id));
  return (
    <>
      <h2 className="section-title">{target ? pending ? "Pairing request" : "Agent connection" : "Connected agents"}</h2>
      <div className="card connector-list">
        {error && <p role="alert" className="artifact-error">{error} <button type="button" className="btn small" onClick={refresh}>Retry</button></p>}
        {!matches && !error && <p role="status">Checking connections…</p>}
        {!error && matches?.length === 0 && (
          <p>{target ? "This connection is no longer available. Check that you’re signed in to the right account." : "No agents connected yet."}</p>
        )}
        {!target && !!matches?.length && <p>Open Settings in a conversation to change your agent’s models and behavior.</p>}
        {compact && (
          <div className="search">
            <IconSearch aria-hidden />
            <input type="search" ref={search} value={query} aria-label="Find agent or project" placeholder="Find agent or project"
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === "Escape" && !e.nativeEvent.isComposing) setQuery(""); }} />
            {query && <button type="button" aria-label="Clear agent search" onClick={() => {
              setQuery("");
              search.current?.focus();
            }}><IconClose aria-hidden /></button>}
          </div>
        )}
        {term && <p role="status">{visible.size ? `${visible.size} of ${matches?.length} connections` : "No matching connections."}</p>}
        {/* Keep draft access selections when the list is filtered. */}
        {matches?.map(c => (
          <ConnectorRow key={c.id + c.state} connector={c} refresh={refresh} compact={compact} hidden={!visible.has(c.id)} />
        ))}
        {target && <Link className="connections-link" href="/settings?section=agents">View all connections →</Link>}
      </div>
    </>
  );
}

export function ResourceSettingsScreen({ id, backTo = "/settings" }: { id: string; backTo?: string }) {
  const { view, error } = useSettingsResource(id);
  const [proposal, setProposal] = useState<SettingsProposal | null>(null);
  const [audit, setAudit] = useState<Awaited<ReturnType<typeof controlAPI.audit>> | null>(null);
  const [auditError, setAuditError] = useState("");
  const loadAudit = (before?: string) => { void controlAPI.audit(id, before).then((r) => setAudit((a) => before && a ? { ...r, audit: [...a.audit, ...r.audit] } : r)).catch((e: Error) => setAuditError(e.message)); };
  useEffect(() => { setProposal(null); setAudit(null); loadAudit(); }, [id]);
  return <div className="page"><TopBar title={view?.resource.label || "Integration settings"} backTo={backTo} /><div className="page-body">{error && <p role="alert" className="artifact-error">{error}</p>}{view ? <><GenericSettingsForm resource={view.resource} proposal={proposal} onProposal={setProposal} /><SettingsControls view={view} proposal={proposal} onProposal={setProposal} onResult={() => loadAudit()} /><details className="settings-audit"><summary>Settings history</summary>{audit?.audit.map((a) => <div key={a.id}><strong>{a.event}</strong> · {new Date(a.created_at).toLocaleString()}<pre>{JSON.stringify(a.detail, null, 2)}</pre></div>)}{audit?.next_before && <button className="btn small" onClick={() => loadAudit(audit.next_before)}>Earlier changes</button>}{auditError && <p>{auditError}</p>}</details></> : !error && <p>Loading settings…</p>}</div></div>;
}
