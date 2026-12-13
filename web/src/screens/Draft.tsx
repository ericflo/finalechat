import { useEffect, useMemo, useRef, useState } from "react";
import { Sheet } from "../components/Common";
import { IconChevron, IconFolder, IconSend, IconSettings } from "../components/Icons";
import { ProjectPickerSheet, directoryChoices, relayName, relayProfiles, startSession, starterHost, startsWithoutRelay, useSessionStarters, type SessionStarter } from "../components/NewSession";
import { RunningRelays, agentName, runningRelays } from "../components/Relay";
import { ResourceSettingsSheet } from "../components/ThreadSettings";
import { SettingsForm, formSummary, startModel, startParameters, type FormModel } from "../components/SettingsForm";
import { TopBar } from "../components/TopBar";
import { navigate } from "../lib/router";
import { useStore } from "../lib/store";
import { readStartDraft, saveStartDraft } from "../lib/startDraft";
import { useGrowingTextarea } from "../lib/useGrowingTextarea";
import { STARTER_KEY, sessionStarters } from "../lib/sessionStarters";
import { pickDefaultStarter, pickableStarters, starterDisplayName } from "../lib/starters";

const home = (p: string) => p.replace(/^\/(?:home|Users)\/[^/]+/, "~");
/** "~/x" typed on the phone, read on the machine whose project is root. */
const fromHome = (p: string, root: string) => {
  const h = root.match(/^\/(?:home|Users)\/[^/]+/)?.[0];
  return h && /^~(\/|$)/.test(p) ? h + p.slice(1) : p;
};
/** "eagent" stays as written; "the agent" starts a sentence as "The agent". */
const cap = (s: string) => (s.startsWith("the ") ? "T" + s.slice(1) : s);
const base = (p: string) => p.replace(/\/+$/, "").split("/").pop() || p;
const readStorage = (key: string): string | null => {
  if (!key) return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeStorage = (key: string, value: string) => {
  if (!key) return;
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
};
const readOptions = (key: string): Record<string, unknown> => {
  const text = readStorage(key);
  if (!text) return {};
  try {
    const raw: unknown = JSON.parse(text);
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** An agent and folder a relay session started with from this device. */
type RecentRelay = { relay: string; dir: string };

function readRecent(key: string): RecentRelay[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((r): r is RecentRelay => !!r && typeof r.relay === "string" && r.relay !== "" && typeof r.dir === "string" && r.dir !== "");
  } catch {
    return [];
  }
}

/** Keeps the last five distinct agent and folder pairs, newest first. */
function rememberRecent(key: string, r: RecentRelay) {
  try {
    const next = [r, ...readRecent(key).filter((x) => x.relay !== r.relay || x.dir !== r.dir)].slice(0, 5);
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // ignore
  }
}

/** A first message stays with its selected host. A deliberate host switch
 * carries the message along. Nothing is started until the user presses Start. */
export function DraftSessionScreen({ resourceId }: { resourceId: string | null }) {
  const owner = useStore(s => s.user ? s.user.id : "");
  const [draft, setDraft] = useState(() => {
    const saved = readStartDraft(owner);
    return resourceId && saved?.resourceId !== resourceId ? null : saved;
  });
  const [restored, setRestored] = useState(!!draft);
  const wanted = resourceId ?? draft?.resourceId;
  const { starters, loaded } = useSessionStarters(wanted);
  const [rememberedStarter, setRememberedStarter] = useState<string | null>(() => readStorage(STARTER_KEY));
  const starter = wanted ? starters.find((s) => s.resource.id === wanted) : pickDefaultStarter(starters, rememberedStarter);
  const activeId = starter?.resource.id ?? "";
  const pickable = useMemo(() => pickableStarters(starters, starter?.resource.id ?? null), [starters, starter?.resource.id]);
  const choices = useMemo(() => (starter ? directoryChoices(starter.resource) : null), [starter]);
  const key = activeId ? `fc.draft.${activeId}.cwd` : "";
  const [cwdByKey, setCwdByKey] = useState<{ key: string; value: string | null }>(() => ({ key, value: readStorage(key) }));
  const cwd = cwdByKey.key === key ? cwdByKey.value : readStorage(key);
  const [pickingStarter, setPickingStarter] = useState(false);
  const [picking, setPicking] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const text = draft?.text ?? "";
  const updateText = (value: string, target = activeId) => {
    const next = value ? { text: value, resourceId: target, owner } : null;
    setDraft(next);
    setRestored(false);
    saveStartDraft(next);
  };
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelled = useRef(false);
  // Who does the work: a relay profile's name, or "" for the integration
  // itself when its session.start accepts no relay. The last choice is
  // remembered per connector.
  const profiles = useMemo(() => (starter ? relayProfiles(starter.resource) : []), [starter]);
  const host = starter ? starterHost(starter) : "the agent";
  const canSelf = starter ? startsWithoutRelay(starter.resource) : true;
  // Agents already running on that machine, so the user can go to one
  // instead of starting another.
  const running = useMemo(() => (starter ? runningRelays(starter.resource) : []), [starter]);
  const agentKey = starter ? `fc.draft.${starter.connector.id}.agent` : "";
  const remembered = useMemo(() => readStorage(agentKey) ?? "", [agentKey]);
  const [pickedByConn, setPickedByConn] = useState<{ conn: string; name: string } | null>(null);
  const picked = pickedByConn && pickedByConn.conn === starter?.connector.id ? pickedByConn.name : null;
  // An integration that always relays starts the remembered profile, else
  // the first it lists (its default).
  const relay = profiles.find((p) => p.name === (picked ?? remembered)) ?? (canSelf ? null : (profiles[0] ?? null));
  const who = relay ? relayName(relay) : host;
  const pickAgent = (name: string) => {
    if (starter) setPickedByConn({ conn: starter.connector.id, name });
    writeStorage(agentKey, name);
  };
  const agents = [...(canSelf ? [{ name: "", short: host, title: `${host} does the work` }] : []), ...profiles.map((p) => ({ name: p.name, short: relayName(p), title: `${host} starts ${p.label} and passes your messages on` }))];
  // Agent and folder pairs this device started relays with, still offered.
  const recentKey = starter ? `fc.draft.${starter.connector.id}.recent` : "";
  const recent = useMemo(
    () =>
      (recentKey ? readRecent(recentKey) : []).flatMap((r) => {
        const p = profiles.find((x) => x.name === r.relay);
        return p ? [{ ...r, agent: agentName(p.agent, relayName(p)), folder: base(r.dir), title: `${p.label} in ${home(r.dir)}` }] : [];
      }),
    [recentKey, profiles],
  );
  // The options the agent asks for when it starts a session (its
  // configuration and models, or the model of the agent it relays to),
  // remembered per connector. Each input says which agent choice it applies
  // to; only those are offered.
  const startAction = starter?.resource.descriptor.actions?.find((a) => a.operation === "session.start");
  const optionsKey = starter ? `fc.draft.${starter.connector.id}.options` : "";
  const [optionsByKey, setOptionsByKey] = useState<{ key: string; values: Record<string, unknown> }>(() => ({ key: optionsKey, values: readOptions(optionsKey) }));
  const options = optionsByKey.key === optionsKey ? optionsByKey.values : readOptions(optionsKey);
  const saveOptions = (next: Record<string, unknown>) => {
    setOptionsByKey({ key: optionsKey, values: next });
    writeStorage(optionsKey, JSON.stringify(next));
  };
  const [optionsOpen, setOptionsOpen] = useState(false);
  const built = starter && startAction?.inputs?.length ? startModel(starter.resource.descriptor, startAction, options, saveOptions, { relay: relay?.name ?? "" }) : null;
  const form = built && built.items.length ? built : null;
  const summary = form ? formSummary(form) : [];
  // A relayed agent may start with nothing to do yet; without one the
  // integration needs a task.
  const ready = !!starter?.online && (!!text.trim() || !!relay);
  // Set again on mount: StrictMode's dev remount would otherwise leave it true.
  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
    };
  }, []);
  const dir = cwd ?? choices?.root ?? "";
  const choose = (path: string) => {
    setCwdByKey({ key, value: path });
    setPicking(false);
    writeStorage(key, path);
  };
  const chooseStarter = (s: SessionStarter) => {
    if (text) updateText(text, s.resource.id);
    setRememberedStarter(s.resource.id);
    writeStorage(STARTER_KEY, s.resource.id);
    setPickingStarter(false);
    setPicking(false);
    setOptionsOpen(false);
    setSettingsOpen(false);
    setError(null);
    navigate(`/new/${s.resource.id}`, { replace: true });
  };

  const send = async () => {
    if (!starter || busy || !ready) return;
    setBusy(true);
    setError(null);
    writeStorage(STARTER_KEY, starter.resource.id);
    // Once submitted it may run even if the user leaves during startup.
    // Only offer the text again after a failure on this screen.
    if (draft) saveStartDraft(null);
    let started = false;
    try {
      const threadId = await startSession(starter, text, dir || null, relay, form ? startParameters(form) : {}, setStatus, () => cancelled.current, () => { started = true; });
      if (cancelled.current) return;
      if (relay && dir) rememberRecent(recentKey, { relay: relay.name, dir });
      navigate(`/t/${threadId}`, { replace: true });
    } catch (err) {
      if (!cancelled.current) {
        if (started) setDraft(null);
        else if (draft) saveStartDraft(draft);
        setRestored(false);
        setError(err instanceof Error ? err.message : "Could not start the session.");
        setStatus(null);
        setBusy(false);
      }
    }
  };

  // One row per thing it will run with. A relayed agent with one (its model
  // and effort) has it under the agent's own name, which the picker above
  // already says: call that row what it is. With more, each keeps the name
  // the host gave it, and a row for a single option says what the host
  // says of it.
  const optionsTitle = relay ? `${who}'s model and reasoning effort for this session` : "Configuration and models for this session";
  const rows = summary.map((l) => ({ ...l, label: relay && summary.length === 1 ? "Model" : l.title, tip: l.hint || optionsTitle }));
  return (
    <div className="page draft-page">
      <TopBar
        title="New session"
        subtitle={starter ? `${starter.connector.name}${starter.online ? "" : " · offline"}` : loaded ? "not connected" : "loading…"}
        backTo="/"
        right={
          starter ? (
            <button type="button" className="icon-btn" aria-label="Settings" disabled={busy} title="Project settings" onClick={() => setSettingsOpen(true)}>
              <IconSettings aria-hidden="true" />
            </button>
          ) : null
        }
      />
      <div className={starter ? "draft-workspace" : ""}>
        <div className="draft">
          {!loaded && <div className="skeleton" style={{ height: 150 }} />}
          {loaded && !starter && (
            <div className="empty">
              <h2>Not connected</h2>
              <p>Start the agent&rsquo;s connector in the project.</p>
              <CheckHost />
              {pickable.length > 0 && (
                <button type="button" className="btn primary" style={{ marginTop: 12 }} onClick={() => setPickingStarter(true)}>
                  Choose a connected host
                </button>
              )}
            </div>
          )}
          {starter && (
            <>
              {pickable.length > 1 && (
                <section>
                  <div className="setup-list" role="group" aria-label="Which host">
                    <button
                      type="button"
                      className="setup-row"
                      aria-label={`Host: ${starterDisplayName(starter)}. Change`}
                      title={`${starter.connector.name}${starter.online ? "" : " · offline"}. Tap to change.`}
                      disabled={busy}
                      onClick={() => setPickingStarter(true)}
                    >
                      <span className="k">Host</span>
                      <span className="v starter-v">
                        <span className={`starter-dot${starter.online ? " online" : ""}`} aria-hidden="true" />
                        <span className="starter-name">{starterDisplayName(starter)}</span>
                      </span>
                      <IconChevron aria-hidden="true" />
                    </button>
                  </div>
                </section>
              )}
              {!starter.online && (
                <div className="draft-warn offline">
                  <p>{cap(host)} is offline. Reconnect it on the host to start a session.</p>
                  <CheckHost />
                </div>
              )}
              {profiles.length > 0 && (
                <section>
                  <h2 className="draft-label" id="draft-agent">
                    Agent
                  </h2>
                  <div className="agent-picker" role="group" aria-labelledby="draft-agent">
                    {agents.map((o) => {
                      const active = (relay?.name ?? "") === o.name;
                      return (
                        <button key={o.name || "-self"} type="button" className={`agent-option${active ? " active" : ""}`} aria-pressed={active} title={o.title} disabled={busy} onClick={() => pickAgent(o.name)}>
                          {o.short}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
              <section>
                <div className="setup-list" role="group" aria-label="What it will run with">
                  {rows.map((l) => (
                    <button key={l.title} type="button" className={`setup-row${l.changed ? " changed" : ""}`} title={l.tip} disabled={busy} onClick={() => setOptionsOpen(true)}>
                      <span className="k">{l.label}</span>
                      <span className="v">{l.text || "—"}</span>
                      <IconChevron aria-hidden="true" />
                    </button>
                  ))}
                  <button type="button" className="setup-row" title={`${relay ? `${who} works` : "Starts"} in ${home(dir)}. Tap to change.`} aria-label={`Folder: ${home(dir)}. Change`} disabled={busy} onClick={() => setPicking(true)}>
                    <span className="k">Folder</span>
                    <span className="v mono">{home(dir)}</span>
                    <IconChevron aria-hidden="true" />
                  </button>
                </div>
                <p className="draft-note">{relay ? `${cap(host)} starts ${who} in this folder and passes your messages on.` : `${cap(host)} does the work itself, starting in this folder.`}</p>
              </section>
              {recent.length > 0 && (
                <section>
                  <h2 className="draft-label" id="draft-recent">
                    Recent
                  </h2>
                  <div className="recent-picker" role="group" aria-labelledby="draft-recent">
                    {recent.map((r) => {
                      const active = relay?.name === r.relay && dir === r.dir;
                      return (
                        <button
                          key={`${r.relay}:${r.dir}`}
                          type="button"
                          className={`recent-chip${active ? " active" : ""}`}
                          aria-pressed={active}
                          title={r.title}
                          disabled={busy}
                          onClick={() => {
                            pickAgent(r.relay);
                            choose(r.dir);
                          }}
                        >
                          {r.agent} <span className="in">in</span> <span className="dir">{r.folder}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
              {running.length > 0 && <RunningRelays relays={running} />}
            </>
          )}
        </div>
        {starter && (
          <FirstMessage
            who={who} dir={dir} optional={!!relay} text={text} ready={ready} busy={busy}
            restored={restored} status={status} error={error}
            onChange={updateText} onStart={() => void send()}
          />
        )}
      </div>
      {pickingStarter && pickable.length > 0 && <ProjectPickerSheet starters={pickable} current={starter?.resource.id ?? null} onSelect={chooseStarter} onClose={() => setPickingStarter(false)} />}
      {picking && choices && <DirectorySheet choices={choices} current={dir} who={relay ? who : null} host={host} onChoose={choose} onClose={() => setPicking(false)} />}
      {settingsOpen && starter && <ResourceSettingsSheet resourceId={starter.resource.id} onClose={() => setSettingsOpen(false)} />}
      {optionsOpen && form && <StartOptionsSheet form={form} onReset={() => form.reset(form.items.map((i) => i.key))} onClose={() => setOptionsOpen(false)} />}
    </div>
  );
}

function CheckHost() {
  const [checking, setChecking] = useState(false);
  return (
    <button className="btn small" type="button" disabled={checking} onClick={async () => {
      setChecking(true);
      await sessionStarters.refresh();
      setChecking(false);
    }}>
      {checking ? "Checking…" : "Check again"}
    </button>
  );
}

interface FirstMessageProps {
  who: string;
  dir: string;
  optional: boolean;
  text: string;
  ready: boolean;
  busy: boolean;
  restored: boolean;
  status: string | null;
  error: string | null;
  onChange: (value: string) => void;
  onStart: () => void;
}

function FirstMessage({ who, dir, optional, text, ready, busy, restored, status, error, onChange, onStart }: FirstMessageProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useGrowingTextarea(ref, text);
  useEffect(() => {
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <form className="first-message card" aria-busy={busy} onSubmit={(e) => { e.preventDefault(); onStart(); }}>
      <div className="first-heading">
        <label htmlFor="first-message">First message {optional && <span>· Optional</span>}</label>
        {restored && <span role="status">Draft restored</span>}
      </div>
      <textarea
        dir="auto"
        ref={ref} id="first-message" rows={2} value={text} disabled={busy} maxLength={32768}
        placeholder={optional ? `Message ${who}` : "What should it do?"}
        aria-label={optional ? `First message to ${who}, optional` : "What should it do?"}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
          if (e.key === "Enter" && !e.shiftKey && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onStart();
          }
        }}
      />
      {error && <p className="draft-warn error" role="alert">{error}</p>}
      {status && <p className="draft-note" role="status">{status}</p>}
      <div className="first-actions">
        <span title={home(dir)} className="first-target"><IconFolder aria-hidden="true" /><b>{base(home(dir))}</b></span>
        <button type="submit" className="btn primary" aria-label={`Start the session with ${who}`}
          aria-keyshortcuts="Meta+Enter Control+Enter" disabled={busy || !ready}>
          {busy ? <span className="spinner" /> : <IconSend aria-hidden="true" />}
          <span>{busy ? "Starting…" : `Start ${who}`}</span>
        </button>
      </div>
      <p className="first-shortcut">Press {navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl"} + Enter to start</p>
    </form>
  );
}

function DirectorySheet({ choices, current, who, host, onChoose, onClose }: { choices: ReturnType<typeof directoryChoices>; current: string; who: string | null; host: string; onChoose: (p: string) => void; onClose: () => void }) {
  const [custom, setCustom] = useState("");
  // An absolute path, or ~/… (read as the home folder on the project's machine).
  const typed = fromHome(custom.trim(), choices.root).replace(/(.)\/+$/, "$1");
  const isPath = /^(\/|~(\/|$))/.test(typed);
  // Anything else typed narrows the lists: "snow" finds ~/Development/snowdown.
  const q = custom.trim().toLowerCase();
  const matches = (p: string) => !q || (isPath ? p.startsWith(typed) : home(p).toLowerCase().includes(q));
  const groups: { title: string; paths: string[] }[] = [
    { title: "Project", paths: [choices.root] },
    { title: "Recent", paths: choices.recent.filter((p) => p !== choices.root) },
    { title: "Inside the project", paths: choices.children },
    { title: "Next to the project", paths: choices.siblings },
  ].map((g) => ({ ...g, paths: g.paths.filter(matches) }));
  const found = [...new Set(groups.flatMap((g) => g.paths))];
  const pick = isPath ? typed : q && found.length === 1 ? found[0] : null;
  // The Sheet focuses its first field, which on a phone raises the keyboard
  // over the folders. Start on the folders; typing is a tap away.
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(".item.active, .item")?.focus({ preventScroll: true });
  }, []);
  return (
    <Sheet onClose={onClose} label="Start in">
      <div style={{ padding: "4px 6px" }}>
        <h2 style={{ fontSize: 18, marginBottom: 6 }}>{who ? `Where ${who} works` : "Start in"}</h2>
        <p style={{ marginBottom: 10 }}>{who ? `${cap(host)} starts ${who} in this folder; the session\u2019s settings and logs stay with the project.` : "The session\u2019s first commands run here; its settings and logs stay with the project."}</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (pick) onChoose(pick);
          }}
          style={{ display: "flex", gap: 8, marginBottom: 6 }}
        >
          <input value={custom} placeholder="Find a folder, or ~/path" aria-label="Find a folder or type a path" enterKeyHint="go" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setCustom(e.target.value)} style={{ flex: 1, minWidth: 0, fontFamily: "var(--mono)" }} />
          <button type="submit" className="btn" disabled={!pick}>
            Use
          </button>
        </form>
        <div ref={list}>
          {groups
            .filter((g) => g.paths.length > 0)
            .map((g) => (
              <div key={g.title}>
                <div className="section-title">{g.title}</div>
                {g.paths.map((p) => (
                  <button key={p} type="button" className={`item${p === current ? " active" : ""}`} onClick={() => onChoose(p)}>
                    <IconFolder /> <span style={{ fontFamily: "var(--mono)", fontSize: 13, overflow: "hidden", textOverflow: "ellipsis" }}>{home(p)}</span>
                  </button>
                ))}
              </div>
            ))}
        </div>
        {q && !isPath && found.length === 0 && <p style={{ marginTop: 10 }}>No folder here matches. Type a full path, like ~/Development/project.</p>}
      </div>
    </Sheet>
  );
}

/** The inputs the agent declares for starting a session, as a form: each
 * left alone comes from the project (or from the configuration chosen). */
function StartOptionsSheet({ form, onReset, onClose }: { form: FormModel; onReset: () => void; onClose: () => void }) {
  const any = form.items.some((i) => form.state(i.key).set);
  // The first choice (the configuration) stays in view while the rest scroll.
  const [first] = formSummary(form);
  return (
    <Sheet onClose={onClose} label="Session options" className="start-sheet">
      <div className="start-sheet-head">
        <h2>This session</h2>
        {first && first.text ? (
          <p className={`start-sheet-status${first.changed ? " changed" : ""}`} aria-live="polite">
            {first.title}: <strong>{first.text}</strong>
          </p>
        ) : null}
        <p>This device keeps your choices for the next new session here. Anything you leave alone keeps its default.</p>
      </div>
      <div className="start-sheet-body">
        <SettingsForm model={form} />
      </div>
      <div className="start-sheet-foot">
        <button type="button" className="btn" disabled={!any} onClick={onReset}>
          Reset all
        </button>
        <button type="button" className="btn primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Sheet>
  );
}
