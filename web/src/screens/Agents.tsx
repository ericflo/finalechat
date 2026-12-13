import { useEffect, useRef, useState, type FormEvent } from "react";
import { ExampleCommands, INTEGRATIONS, InstallCommands, type Agent } from "../components/AgentSetup";
import { ConfirmSheet, CopyButton, Link } from "../components/Common";
import { IconCheck, IconChevron, IconPlus, IconTrash } from "../components/Icons";
import { TopBar } from "../components/TopBar";
import { api } from "../lib/api";
import { toast } from "../lib/store";
import { relativeTime } from "../lib/time";
import type { APIToken } from "../lib/types";
import "./agents.css";

export function AgentsScreen({ fromInbox }: { fromInbox?: boolean }) {
  const [agent, setAgent] = useState<Agent>("Claude Code");
  return (
    <div className="page agents-page">
      <TopBar title="Connect an agent" backTo={fromInbox ? "/" : "/settings?section=agents"} />
      <main className="page-body agent-setup">
        <TokenManager />
        <section className="card agent-install" aria-labelledby="installation">
          <h2 id="installation">Set up your agent</h2>
          <p className="agent-hint">Run these commands in order on the computer where your agent runs. Paste the token when prompted during sign-in.</p>
          <InstallCommands agent={agent} onChange={setAgent} />
          <p className="agent-next" aria-live="polite">{INTEGRATIONS[agent].detail} <Link href="/">Open inbox →</Link></p>
        </section>
        <details className="card agent-manual">
          <summary><IconChevron aria-hidden="true" />Use cURL or another agent</summary>
          <p className="agent-hint">Run the first command and paste the token at the prompt. The examples use the same <code>quickstart</code> thread.</p>
          <ExampleCommands cli={false} environment />
          <div className="agent-guides"><Link href="/agents">Agent guide →</Link><Link href="/api/">API reference →</Link></div>
        </details>
      </main>
    </div>
  );
}

type NewToken = { token: APIToken; secret: string };

// Keep the full value out of setup snippets, shell history and saved UI state.
// Only an explicit reveal puts the value in the document.
function TokenReceipt({ result, onDone }: { result: NewToken; onDone: () => void }) {
  const [revealed, setRevealed] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  return (
    <div className="token-receipt">
      <h3 ref={title} tabIndex={-1}><IconCheck aria-hidden="true" /> Token created</h3>
      <p>Save this token before leaving. You won’t be able to see it again.</p>
      <div className="token-value">
        <code>{revealed ? result.secret : result.token.prefix + "••••••••••••"}</code>
        <button type="button" aria-label={revealed ? "Hide token" : "Show token"} onClick={() => setRevealed(!revealed)}>{revealed ? "Hide" : "Show"}</button>
      </div>
      <div className="token-actions">
        <CopyButton text={result.secret} className="btn primary" label="Copy token" showLabel />
        <button type="button" className="btn" onClick={onDone}>I’ve saved it</button>
      </div>
    </div>
  );
}

function TokenManager() {
  const [tokens, setTokens] = useState<APIToken[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [receipt, setReceipt] = useState<NewToken | null>(null);
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState<APIToken | null>(null);
  const [expanded, setExpanded] = useState(false);
  const newButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    api.listTokens().then(
      r => { if (active) setTokens(r.tokens); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [attempt]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !tokens) return;
    setBusy(true);
    try {
      const result = await api.createToken(name.trim() || defaultTokenName());
      setTokens([result.token, ...tokens]);
      setReceipt(result);
      setCreating(false);
      setName("");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not create token", "error");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (t: APIToken) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.revokeToken(t.id);
      setReceipt(current => current?.token.id === t.id ? null : current);
      setTokens(current => current?.filter(token => token.id !== t.id) ?? null);
      toast("Token revoked");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not revoke", "error");
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    setCreating(false);
    setName("");
    setReceipt(null);
    requestAnimationFrame(() => newButton.current?.focus());
  };
  const form = tokens && (creating || tokens.length === 0);
  const limit = 3;
  return (
    <section className="card token-manager" aria-labelledby="tokens">
      <div className="token-header">
        <h2 id="tokens">Agent tokens</h2>
        {tokens && !receipt && !form && (
          <button ref={newButton} type="button" className="btn small" disabled={busy} onClick={() => setCreating(true)}>
            <IconPlus aria-hidden="true" /> New token
          </button>
        )}
      </div>
      {failed ? (
        <div className="token-error" role="alert">
          Couldn’t load tokens.
          <button className="btn small" type="button" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Try again</button>
        </div>
      ) : !tokens ? (
        <div className="skeleton" aria-label="Loading tokens" />
      ) : receipt ? (
        <TokenReceipt result={receipt} onDone={close} />
      ) : form && (
        <form onSubmit={create}>
          <p className="agent-hint">A token gives an agent access to your account. Use a separate token for each computer so you can disconnect it later.</p>
          <div className="field">
            <label htmlFor="token-name">Token name</label>
            <input id="token-name" autoFocus={creating} placeholder={defaultTokenName()} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="token-actions">
            <button type="submit" className="btn primary" disabled={busy}>{busy ? "Creating…" : "Create token"}</button>
            {creating && <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>}
          </div>
        </form>
      )}
      {tokens && tokens.length > 0 && (
        <div className="token-list">
          {(expanded ? tokens : tokens.slice(0, limit)).map(t => (
            <div key={t.id} className="token-row">
              <div>
                <div className="name">{t.name}</div>
                <div className="meta">
                  {t.prefix}… · {t.last_used_at ? `used ${relativeTime(t.last_used_at)}` : "never used"}
                </div>
              </div>
              <button type="button" className="icon-btn" aria-label={`Revoke ${t.name}`} title="Revoke token" disabled={busy} onClick={() => setRevoking(t)}>
                <IconTrash />
              </button>
            </div>
          ))}
          {tokens.length > limit && (
            <button type="button" className="token-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? "Show fewer tokens" : `Show all ${tokens.length} tokens`}
            </button>
          )}
        </div>
      )}
      {revoking && (
        <ConfirmSheet
          title={`Revoke “${revoking.name}”?`}
          body={`Agents using ${revoking.prefix}… stop working immediately. Create a new token to reconnect them.`}
          confirmLabel="Revoke token"
          danger
          onClose={() => setRevoking(null)}
          onConfirm={() => void revoke(revoking)}
        />
      )}
    </section>
  );
}

function defaultTokenName(): string {
  const ua = navigator.userAgent;
  if (/Mac/.test(ua) && !/iPhone|iPad/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows PC";
  if (/Linux/.test(ua) && !/Android/.test(ua)) return "Linux box";
  return "Agent token";
}
