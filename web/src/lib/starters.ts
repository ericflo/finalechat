/** Minimal starter shape needed to display and choose between connected hosts. */
export interface StarterLike {
  resource: { id: string; label: string };
  connector: { id: string; name: string; provider: string };
  online: boolean;
}

const knownProvider = (p: string) =>
  p === "claude-code" ? "Claude Code" : p === "codex" ? "Codex" : p === "antigravity" ? "Antigravity" : p;

/** Extracts the host/machine qualifier from a connector name such as
 * "eagent · llmbox · Development" by dropping a leading provider name and a
 * trailing project label. Returns "" when nothing distinguishes it further. */
export function starterQualifier(connectorName: string, provider: string, resourceLabel: string): string {
  const parts = connectorName
    .split("·")
    .map((p) => p.trim())
    .filter(Boolean);
  const prov = provider.trim().toLowerCase();
  const provLabel = knownProvider(provider.trim()).toLowerCase();
  if (parts.length > 0 && (parts[0]!.toLowerCase() === prov || parts[0]!.toLowerCase() === provLabel)) {
    parts.shift();
  }
  const label = resourceLabel.trim().toLowerCase();
  if (parts.length > 0 && label !== "" && parts[parts.length - 1]!.toLowerCase() === label) {
    parts.pop();
  }
  return parts.join(" · ");
}

/** Short label for a starter in pickers: "llmbox · Development" when a host
 * qualifier is present, otherwise the project label (or connector name). */
export function starterDisplayName(s: StarterLike): string {
  const label = s.resource.label.trim();
  const qual = starterQualifier(s.connector.name, s.connector.provider, label);
  if (qual && label) return `${qual} · ${label}`;
  return label || qual || s.connector.name.trim();
}

/** Picks which starter /new opens on: the remembered one if it is online, else
 * the first online starter, else the remembered one, else the first starter. */
export function pickDefaultStarter<T extends StarterLike>(starters: readonly T[], rememberedId: string | null): T | undefined {
  if (rememberedId) {
    const rememberedOnline = starters.find((s) => s.resource.id === rememberedId && s.online);
    if (rememberedOnline) return rememberedOnline;
  }
  const firstOnline = starters.find((s) => s.online);
  if (firstOnline) return firstOnline;
  if (rememberedId) {
    const remembered = starters.find((s) => s.resource.id === rememberedId);
    if (remembered) return remembered;
  }
  return starters[0];
}

/** Starters offered in the /new picker: every online starter, plus the
 * currently selected starter if it happens to be offline. Online starters
 * come first while keeping relative order within each group. */
export function pickableStarters<T extends StarterLike>(starters: readonly T[], currentId: string | null): T[] {
  const online = starters.filter((s) => s.online);
  const currentOffline = currentId ? starters.filter((s) => !s.online && s.resource.id === currentId) : [];
  return [...online, ...currentOffline];
}

// ---------------------------------------------------------------------------
// Reading the account's starters. Pure, so it runs under plain Node in
// web/tests/starters.mjs; lib/sessionStarters.ts gives it the real API and
// this device's storage.

/** What a pass reads of a settings resource and its connector. */
export interface StartableResource {
  id: string;
  label: string;
  descriptor: { actions?: readonly { operation: string }[] };
}
export interface ListedConnector {
  id: string;
  name: string;
  provider: string;
  state: string;
  online?: boolean;
  last_seen_at?: string | null;
}
/** A settings resource whose connector can start a new agent session. */
export interface LoadedStarter<R extends StartableResource = StartableResource, C extends ListedConnector = ListedConnector> {
  resource: R;
  connector: C;
  online: boolean;
}
/** The three reads a pass makes. */
export interface StarterSource<R extends StartableResource, C extends ListedConnector> {
  connectors(): Promise<{ connectors: C[] }>;
  connector(id: string): Promise<{ connector: C; online: boolean; resources: R[] }>;
  resource(id: string): Promise<{ resource: R; connector: C; online: boolean }>;
}

const startsSessions = (r: StartableResource) => !!r.descriptor?.actions?.some((a) => a.operation === "session.start");

/** Whether the connector list says a connector is online now: the server's
 * own word, or for a server that gives none, a heartbeat within the last 90
 * seconds by this device's clock. */
export function listedOnline(c: ListedConnector, now: number = Date.now()): boolean {
  if (c.state !== "active") return false;
  if (typeof c.online === "boolean") return c.online;
  return !!c.last_seen_at && now - new Date(c.last_seen_at).getTime() < 90000;
}

/** The server no longer has it, or no longer shows it to this account. */
const gone = (e: unknown) => {
  const status = (e as { status?: unknown } | null)?.status;
  return status === 403 || status === 404;
};

/** One pass over the account's connectors: the starters of every connector
 * online now, read at the same time, then those named in `keep` (resource
 * ids: the host last used on this device, the one a page is open on) that
 * are not among them. An offline connector's documents are not read:
 * nothing starts there. One that cannot be read this time keeps what
 * `previous` had for it, unless the server says it is gone. Rejects only
 * when the list itself cannot be read. */
export async function loadStarters<R extends StartableResource, C extends ListedConnector>(source: StarterSource<R, C>, keep: readonly string[], previous: readonly LoadedStarter<R, C>[]): Promise<LoadedStarter<R, C>[]> {
  const { connectors } = await source.connectors();
  const online = await Promise.all(
    connectors
      .filter((c) => listedOnline(c))
      .map(async (c): Promise<LoadedStarter<R, C>[]> => {
        try {
          const d = await source.connector(c.id);
          return d.resources.filter(startsSessions).map((r) => ({ resource: r, connector: d.connector, online: d.online }));
        } catch (e) {
          return gone(e) ? [] : previous.filter((s) => s.connector.id === c.id);
        }
      }),
  );
  const found = online.flat();
  const have = new Set(found.map((s) => s.resource.id));
  const kept = await Promise.all(
    [...new Set(keep)]
      .filter((id) => id && !have.has(id))
      .map(async (id): Promise<LoadedStarter<R, C>[]> => {
        try {
          const v = await source.resource(id);
          return v.connector.state === "active" && startsSessions(v.resource) ? [{ resource: v.resource, connector: v.connector, online: v.online }] : [];
        } catch (e) {
          return gone(e) ? [] : previous.filter((s) => s.resource.id === id);
        }
      }),
  );
  return [...found, ...kept.flat()];
}

/** Where the last pass's starters are kept on the device. */
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
export const starterCacheKey = "fc.starters";
/** A copy bigger than this is not kept: the device's storage is small and
 * shared with the inbox's own copy. */
const starterCacheMax = 1_500_000;

function readCachedStarters<R extends StartableResource, C extends ListedConnector>(storage: KeyValue | null): LoadedStarter<R, C>[] {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(starterCacheKey) ?? "null");
    const list = (raw as { starters?: unknown } | null)?.starters;
    if (!Array.isArray(list)) return [];
    const ok = (s: unknown): s is LoadedStarter<R, C> => {
      const x = s as Partial<LoadedStarter> | null;
      return !!x && typeof x.resource?.id === "string" && !!x.resource.descriptor && typeof x.connector?.id === "string" && typeof x.connector.name === "string" && typeof x.online === "boolean";
    };
    return list.every(ok) ? list : [];
  } catch {
    return [];
  }
}

function writeCachedStarters(storage: KeyValue | null, starters: readonly LoadedStarter[]) {
  if (!storage) return;
  try {
    const text = JSON.stringify({ starters });
    if (text.length <= starterCacheMax) storage.setItem(starterCacheKey, text);
    else storage.removeItem(starterCacheKey);
  } catch {
    // Storage full or blocked: the next visit reads them from the server.
    try {
      storage.removeItem(starterCacheKey);
    } catch {
      // ignore
    }
  }
}

export interface StarterState<R extends StartableResource, C extends ListedConnector> {
  starters: LoadedStarter<R, C>[];
  /** False until there is something to go by: a pass that ended, or what
   * this device kept from its last visit. */
  loaded: boolean;
}

/** The account's starters as every page shares them. They are shown at once
 * from what the device kept, and a pass replaces them when it ends; a
 * second pass asked for while one runs joins it. */
export function createStarterStore<R extends StartableResource, C extends ListedConnector>(source: StarterSource<R, C>, storage: KeyValue | null, keep: () => string[], now: () => number = Date.now) {
  const cached = readCachedStarters<R, C>(storage);
  let state: StarterState<R, C> = { starters: cached, loaded: cached.length > 0 };
  let running: Promise<void> | null = null;
  // Names the pass whose result counts; forget() moves on from it.
  let current = 0;
  let endedAt = 0;
  const listeners = new Set<() => void>();
  const set = (starters: LoadedStarter<R, C>[], loaded: boolean) => {
    state = { starters, loaded };
    listeners.forEach((l) => l());
  };
  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh(): Promise<void> {
      if (running) return running;
      const mine = ++current;
      running = (async () => {
        try {
          const next = await loadStarters(source, keep(), state.starters);
          if (mine !== current) return; // the account left while it ran
          set(next, true);
          writeCachedStarters(storage, next);
        } catch {
          // The inbox works without integrations: what was shown stays.
          if (mine === current) set(state.starters, true);
        } finally {
          if (mine === current) {
            endedAt = now();
            running = null;
          }
        }
      })();
      return running;
    },
    /** Milliseconds since the last pass ended; Infinity before the first. */
    age: () => (endedAt ? now() - endedAt : Infinity),
    /** The account left this device: nothing of it stays, shown or kept. */
    forget() {
      current++;
      running = null;
      endedAt = 0;
      try {
        storage?.removeItem(starterCacheKey);
      } catch {
        // ignore
      }
      set([], false);
    },
  };
}
