import { useEffect, useState, useSyncExternalStore } from "react";
import { APIError, api } from "../lib/api";
import { controlAPI, providerName, type SettingsCommand, type SettingsResource } from "../lib/artifacts";
import { navigate } from "../lib/router";
import { sessionStarters, wantStarter, type SessionStarter } from "../lib/sessionStarters";
import { starterDisplayName } from "../lib/starters";
import { Sheet } from "./Common";
import { IconCheck } from "./Icons";

export type { SessionStarter };

/** Every online integration that advertises `session.start`, plus the host
 * last used on this device and the one named by `want` (a resource id the
 * page is open on) even when offline. They are shown at once from what the
 * device saw last, shared by every page that asks, and read again while
 * the page is visible so the button appears when the agent comes up. */
export function useSessionStarters(want?: string | null): { starters: SessionStarter[]; loaded: boolean } {
  const state = useSyncExternalStore(sessionStarters.subscribe, sessionStarters.get);
  // A page opened on a host that is not among them waits for a pass that
  // asked for it before saying it is not there.
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    let alive = true;
    const has = () => !want || sessionStarters.get().starters.some((s) => s.resource.id === want);
    const release = want ? wantStarter(want) : null;
    setAsked(false);
    void (async () => {
      // What another page read moments ago is used as it is.
      if (!has() || sessionStarters.age() > 5000) await sessionStarters.refresh();
      // A pass already under way began before this page asked for its host.
      if (!has()) await sessionStarters.refresh();
      if (alive) setAsked(true);
    })();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void sessionStarters.refresh();
    }, 20000);
    return () => {
      alive = false;
      window.clearInterval(timer);
      release?.();
    };
  }, [want]);
  const missing = !!want && !state.starters.some((s) => s.resource.id === want);
  return { starters: state.starters, loaded: state.loaded && (!missing || asked) };
}

/** Where a new session may start, as the integration published it. */
export interface DirectoryChoices {
  root: string;
  recent: string[];
  children: string[];
  siblings: string[];
}

export function directoryChoices(resource: SettingsResource): DirectoryChoices {
  const raw = resource.snapshot.details?.directories as Partial<DirectoryChoices> | undefined;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return { root: typeof raw?.root === "string" ? raw.root : resource.snapshot.context, recent: list(raw?.recent), children: list(raw?.children), siblings: list(raw?.siblings) };
}

/** An agent the integration can start and pass the session's messages to
 * (a relay profile), as the integration published it. */
export interface RelayProfile {
  name: string;
  agent: string;
  label: string;
  model: string;
  effort: string;
}

export function relayProfiles(resource: SettingsResource): RelayProfile[] {
  const raw = resource.snapshot.details?.relay_profiles;
  if (!Array.isArray(raw)) return [];
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return raw
    .filter((p): p is Record<string, unknown> => !!p && typeof p === "object" && text((p as Record<string, unknown>).name) !== "")
    .map((p) => ({ name: text(p.name), agent: text(p.agent), label: text(p.label) || text(p.name), model: text(p.model), effort: text(p.effort) }));
}

/** Who starts the session, as people call it: the connector's provider
 * ("eagent", "Claude Code"), else "the agent". */
export function starterHost(starter: SessionStarter): string {
  return providerName(starter.connector.provider.trim()) || "the agent";
}

/** Whether a session may start without a relay profile, the agent doing the
 * work itself. True unless the action's `relay` parameter is an enum that
 * leaves out "" (an agent that always relays), or there is nothing to pick. */
export function startsWithoutRelay(resource: SettingsResource): boolean {
  if (!relayProfiles(resource).length) return true;
  const relay = resource.descriptor.actions?.find((a) => a.operation === "session.start")?.parameters?.properties?.relay;
  return !relay || !Array.isArray(relay.enum) || relay.enum.includes("");
}

/** "Codex" from "Codex · GPT-6 Astra xhigh". */
export function relayName(p: RelayProfile): string {
  return p.label.split(" · ")[0]?.trim() || p.name;
}

/** "GPT-6 Astra xhigh" from "Codex · GPT-6 Astra xhigh", else model and effort. */
export function relayDetail(p: RelayProfile): string {
  const rest = p.label.split(" · ").slice(1).join(" · ").trim();
  return rest || [p.model, p.effort].filter(Boolean).join(" ");
}

/** Starts a session through the trusted command channel and resolves to the
 * id of its thread once the integration's mirror has created it. With a
 * relay profile, the integration starts that agent to do the work. */
export async function startSession(starter: SessionStarter, prompt: string, cwd: string | null, relay: RelayProfile | null, options: Record<string, unknown>, onStatus: (s: string) => void, cancelled: () => boolean, onStarted: () => void): Promise<string> {
  const host = starterHost(starter);
  onStatus(relay ? `Asking ${host} to start ${relayName(relay)}…` : `Asking ${host} to start the session…`);
  let current: SettingsCommand | null = null;
  // The connector republishes its settings whenever they change (a relay
  // starting or ending elsewhere is enough), so the version read here can be
  // stale by the time the start arrives; one fresh try covers that.
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = (await controlAPI.resource(starter.resource.id)).resource;
    // The options the agent asks for (its declared inputs), as the user set
    // them; only inputs the action still declares are sent.
    const inputs = new Set(r.descriptor.actions?.find((a) => a.operation === "session.start")?.inputs?.map((i) => i.name));
    const parameters: Record<string, unknown> = Object.fromEntries(Object.entries(options).filter(([k, v]) => inputs.has(k) && v !== undefined && v !== ""));
    parameters.prompt = prompt.trim();
    if (cwd && cwd !== directoryChoices(r).root) parameters.cwd = cwd;
    if (relay) {
      if (!relayProfiles(r).some((p) => p.name === relay.name)) throw new Error(`This project no longer offers ${relayName(relay)}.`);
      parameters.relay = relay.name;
    }
    try {
      ({ command: current } = await controlAPI.createCommand(r.id, {
        client_key: crypto.randomUUID(),
        proposal: { operation: "session.start", schema_version: r.descriptor.schema_version, expected_version: r.snapshot.version, generation: r.generation, parameters },
        ttl_seconds: 300,
      }));
    } catch (e) {
      if (attempt === 0 && e instanceof APIError && e.status === 409 && e.code === "conflict") continue;
      throw e;
    }
    while (["queued", "executing"].includes(current.status)) {
      if (cancelled()) throw new Error("cancelled");
      await sleep(1500);
      current = (await controlAPI.command(current.id)).command;
    }
    if (current.status !== "conflicted") break;
  }
  if (!current || current.status !== "succeeded") {
    const message = typeof current?.result?.message === "string" ? current.result.message : `The session did not start (${current?.status ?? "no answer"}).`;
    throw new Error(message);
  }
  onStarted();
  const ref = typeof current.result?.thread === "string" ? current.result.thread : null;
  if (!ref) throw new Error("The session started but its thread was not reported.");
  const started = relay ? `${relayName(relay)} started` : "Session started";
  onStatus(current.result?.interactive === false ? `${started} as a batch run. Waiting for its thread…` : `${started}. Waiting for its thread…`);
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (cancelled()) throw new Error("cancelled");
    try {
      const { thread } = await api.getThread(ref);
      return thread.id;
    } catch {
      await sleep(1500);
    }
  }
  throw new Error("The session started, but its thread has not appeared yet. It will show up in the inbox shortly.");
}

/** Picks the connected host/project for a new session when more than one agent
 * can start one. */
export function ProjectPickerSheet({
  starters,
  current,
  onSelect,
  onClose,
}: {
  starters: SessionStarter[];
  current?: string | null;
  onSelect?: (starter: SessionStarter) => void;
  onClose: () => void;
}) {
  return (
    <Sheet onClose={onClose} label={current ? "Choose host" : "New session"}>
      <div style={{ padding: "4px 6px" }}>
        <h2 style={{ fontSize: 18, marginBottom: 6 }}>{current ? "Choose host" : "New session"}</h2>
        <p style={{ marginBottom: 10 }}>{current ? "Which connected agent should start this session?" : "Which host?"}</p>
        {starters.map((s) => {
          const active = s.resource.id === current;
          return (
            <button
              key={s.resource.id}
              type="button"
              className={`item starter-item${active ? " active" : ""}`}
              aria-current={active ? "true" : undefined}
              onClick={() => {
                onClose();
                if (onSelect) onSelect(s);
                else navigate(`/new/${s.resource.id}`);
              }}
            >
              <span className={`starter-dot${s.online ? " online" : ""}`} aria-hidden="true" />
              <span className="starter-item-text">
                <span>{starterDisplayName(s)}</span>
                <small>
                  {s.connector.name}
                  {s.online ? "" : " · offline"}
                </small>
              </span>
              {active && <IconCheck className="starter-check" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

export function sleep(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms));
}
