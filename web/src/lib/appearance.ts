import { useSyncExternalStore } from "react";

export type Appearance = "system" | "light" | "dark";
export const accents = ["Violet", "Blue", "Teal", "Rose", "Orange", "Slate"] as const;
type Accent = typeof accents[number];
export const chatSizes = [
  { label: "Small", pixels: 14 },
  { label: "Default", pixels: 15.5 },
  { label: "Large", pixels: 18 },
  { label: "Extra large", pixels: 21 },
] as const;
type ChatSize = typeof chatSizes[number];
const key = "fc.appearance";
const sizeKey = "fc.chatSize";
const accentKey = "fc.accent";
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

function readAccent(): Accent {
  try {
    const saved = localStorage.getItem(accentKey);
    return accents.find(color => color === saved) ?? "Violet";
  } catch {
    return "Violet";
  }
}

function readSize(): ChatSize {
  try {
    const saved = localStorage.getItem(sizeKey);
    return chatSizes.find(size => size.label === saved) ?? chatSizes[1];
  } catch {
    return chatSizes[1];
  }
}

let size = readSize();
let preference = read();
let accent = readAccent();

function apply() {
  const theme = preference === "system" ? (system.matches ? "dark" : "light") : preference;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.accent = accent;
  root.style.setProperty("--chat-size", size.pixels + "px");
  // Match native controls and the browser's toolbar to the app, including
  // when a manual choice disagrees with the current OS appearance.
  const color = getComputedStyle(root).getPropertyValue("--bg").trim();
  if (color) {
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach(meta => { meta.content = color; });
  }
}

function update(next: Appearance, color: Accent, text: ChatSize = size) {
  if (preference === next && accent === color && size === text) return;
  if (size !== text) window.dispatchEvent(new Event("finalechat:chat-resize"));
  size = text;
  preference = next;
  accent = color;
  apply();
  listeners.forEach(notify => notify());
}

function save(key: string, value: string | null): boolean {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function setAppearance(next: Appearance): boolean {
  update(next, accent);
  return save(key, next === "system" ? null : next);
}

export function setAccent(color: Accent): boolean {
  update(preference, color);
  return save(accentKey, color === "Violet" ? null : color);
}

export function setChatSize(next: ChatSize): boolean {
  update(preference, accent, next);
  return save(sizeKey, next === chatSizes[1] ? null : next.label);
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export function useAppearance() {
  return useSyncExternalStore(subscribe, () => preference);
}

export function useAccent() {
  return useSyncExternalStore(subscribe, () => accent);
}

export function useChatSize() {
  return useSyncExternalStore(subscribe, () => size);
}

// Apply before React renders, even if the first screen is a direct link.
apply();
system.addEventListener("change", () => { if (preference === "system") apply(); });
window.addEventListener("storage", e => {
  if (e.key === key) update(read(), accent);
  else if (e.key === accentKey) update(preference, readAccent());
  else if (e.key === sizeKey) update(preference, accent, readSize());
  else if (e.key === null) update(read(), readAccent(), readSize());
});
