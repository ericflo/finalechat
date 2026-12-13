import { useSyncExternalStore } from "react";

export type Appearance = "system" | "light" | "dark";
const key = "fc.appearance";
const system = window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

function read(): Appearance {
  try {
    const value = localStorage.getItem(key);
    if (value === "light" || value === "dark") return value;
  } catch {
    // The choice can still be applied to this tab when storage is blocked.
  }
  return "system";
}

let preference = read();

function apply() {
  const theme = preference === "system" ? (system.matches ? "dark" : "light") : preference;
  const root = document.documentElement;
  root.dataset.theme = theme;
  // Match native controls and the browser's toolbar to the app, including
  // when a manual choice disagrees with the current OS appearance.
  const color = getComputedStyle(root).getPropertyValue("--bg").trim();
  if (color) {
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach(meta => { meta.content = color; });
  }
}

function update(next: Appearance) {
  if (preference === next) return;
  preference = next;
  apply();
  listeners.forEach(notify => notify());
}

export function setAppearance(next: Appearance): boolean {
  update(next);
  try {
    if (next === "system") localStorage.removeItem(key);
    else localStorage.setItem(key, next);
    return true;
  } catch {
    return false;
  }
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export function useAppearance() {
  return useSyncExternalStore(subscribe, () => preference);
}

// Apply before React renders, even if the first screen is a direct link.
apply();
system.addEventListener("change", () => { if (preference === "system") apply(); });
window.addEventListener("storage", e => {
  if (e.key === key || e.key === null) update(read());
});
