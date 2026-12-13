import { useSyncExternalStore } from "react";
import { useStore } from "./store";

// Pointer type is a useful default, but a tablet may have a keyboard
// attached. A person's choice belongs to this browser and account.
const prefix = "fc.reply.enter.";
const preferences = new Map<string, boolean>();
const listeners = new Set<() => void>();
const defaultSend = !window.matchMedia("(pointer: coarse)").matches;

function read(key: string) {
  const cached = preferences.get(key);
  if (cached !== undefined) return cached;
  try {
    const saved = localStorage.getItem(key);
    if (saved === "send" || saved === "newline") {
      preferences.set(key, saved === "send");
      return saved === "send";
    }
  } catch {
    // Storage is unavailable. Changes can still apply to this tab.
  }
  preferences.set(key, defaultSend);
  return defaultSend;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

window.addEventListener("storage", event => {
  if (event.key === null) preferences.clear();
  else if (event.key.startsWith(prefix)) preferences.delete(event.key);
  else return;
  listeners.forEach(notify => notify());
});

export function useReplyKeys() {
  const owner = useStore(s => s.user && s.user.id);
  const key = owner ? prefix + owner : null;
  const enterSends = useSyncExternalStore(subscribe, () => key ? read(key) : defaultSend);
  const setEnterSends = (send: boolean) => {
    if (!key) return false;
    preferences.set(key, send);
    listeners.forEach(notify => notify());
    try {
      localStorage.setItem(key, send ? "send" : "newline");
      return true;
    } catch {
      return false;
    }
  };
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
  return { enterSends, setEnterSends, sendKey: enterSends ? "Enter" : modifier + "+Enter" };
}
