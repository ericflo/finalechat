// The account's session starters on this device: one copy that the inbox's
// new-session button and the new-session page both read.
import { controlAPI, type Connector, type SettingsResource } from "./artifacts";
import { createStarterStore, type KeyValue, type LoadedStarter } from "./starters";

/** A settings resource whose connector can start a new agent session. */
export type SessionStarter = LoadedStarter<SettingsResource, Connector>;

/** The host a session was last started on from this device (a resource id). */
export const STARTER_KEY = "fc.draft.starter";

function deviceStorage(): KeyValue | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // storage is blocked
  }
}
const storage = deviceStorage();

// Hosts read even while offline: the one last used here, and any a page
// is open on.
const wanted = new Map<string, number>();
function keep(): string[] {
  const ids = [...wanted.keys()];
  try {
    const last = storage?.getItem(STARTER_KEY);
    if (last) ids.push(last);
  } catch {
    // ignore
  }
  return ids;
}

export const sessionStarters = createStarterStore<SettingsResource, Connector>(controlAPI, storage, keep);

/** Keeps a host's starter read while a page is open on it, online or not.
 * Returns the function that lets it go. */
export function wantStarter(resourceId: string): () => void {
  wanted.set(resourceId, (wanted.get(resourceId) ?? 0) + 1);
  return () => {
    const n = (wanted.get(resourceId) ?? 1) - 1;
    if (n > 0) wanted.set(resourceId, n);
    else wanted.delete(resourceId);
  };
}
