import { useSyncExternalStore } from "react";

type Choice = { outcome: "accepted" | "dismissed" };
type InstallEvent = Event & {
  prompt(): Promise<Choice | void>;
  userChoice: Promise<Choice>;
};
type Status = "manual" | "available" | "prompting" | "accepted" | "dismissed" | "failed" | "installed";

let status: Status = "manual";
let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
function publish(next: Status) {
  status = next;
  for (const listener of listeners) listener();
}

// A browser can offer installation before Settings is opened. Keep the
// one-use event for this tab only and ask solely on an explicit button press.
window.addEventListener("beforeinstallprompt", event => {
  if (typeof (event as InstallEvent).prompt !== "function") return;
  event.preventDefault();
  offer = event as InstallEvent;
  publish("available");
});
window.addEventListener("appinstalled", () => {
  offer = null;
  publish("installed");
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useInstallStatus() {
  return useSyncExternalStore(subscribe, () => status);
}

export async function requestInstall() {
  if (!offer || status !== "available") return;
  const current = offer;
  publish("prompting");
  let outcome: Choice["outcome"] | "failed";
  try {
    const result = await current.prompt() ?? await current.userChoice;
    outcome = result.outcome;
  } catch {
    outcome = "failed";
  }
  // appinstalled or a fresh offer can arrive before the promise settles.
  if (offer !== current) return;
  offer = null;
  publish(outcome);
}
