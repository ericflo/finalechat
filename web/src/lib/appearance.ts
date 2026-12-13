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
export const chatLayouts = ["Bubbles", "Transcript"] as const;
type ChatLayout = typeof chatLayouts[number];
const layoutKey = "fc.chatLayout";
export const inboxDensities = ["Detailed", "Compact"] as const;
type InboxDensity = typeof inboxDensities[number];
const densityKey = "fc.inboxDensity";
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

function readLayout(): ChatLayout {
  try {
    if (localStorage.getItem(layoutKey) === "Transcript") return "Transcript";
  } catch {
    // Keep the standard layout if this tab cannot read saved settings.
  }
  return "Bubbles";
}

function readDensity(): InboxDensity {
  try {
    if (localStorage.getItem(densityKey) === "Compact") return "Compact";
  } catch {
    // Fall back to the full inbox when storage is blocked.
  }
  return "Detailed";
}

let layout = readLayout();
let density = readDensity();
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

function update({ next = preference, color = accent, text = size, rows = density, chat = layout }: {
  next?: Appearance;
  color?: Accent;
  text?: ChatSize;
  rows?: InboxDensity;
  chat?: ChatLayout;
}) {
  if (preference === next && accent === color && size === text && density === rows && layout === chat) return;
  density = rows;
  if (size !== text || layout !== chat) window.dispatchEvent(new Event("finalechat:chat-resize"));
  size = text;
  layout = chat;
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
  update({ next });
  return save(key, next === "system" ? null : next);
}

export function setAccent(color: Accent): boolean {
  update({ color });
  return save(accentKey, color === "Violet" ? null : color);
}

export function setChatSize(next: ChatSize): boolean {
  update({ text: next });
  return save(sizeKey, next === chatSizes[1] ? null : next.label);
}

export function setChatLayout(chat: ChatLayout): boolean {
  update({ chat });
  return save(layoutKey, chat === "Bubbles" ? null : chat);
}

export function setInboxDensity(rows: InboxDensity): boolean {
  update({ rows });
  return save(densityKey, rows === "Detailed" ? null : rows);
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

export function useChatLayout() {
  return useSyncExternalStore(subscribe, () => layout);
}

export function useInboxDensity() {
  return useSyncExternalStore(subscribe, () => density);
}

// Apply before React renders, even if the first screen is a direct link.
apply();
system.addEventListener("change", () => { if (preference === "system") apply(); });
window.addEventListener("storage", e => {
  if (e.key === key) update({ next: read() });
  else if (e.key === accentKey) update({ color: readAccent() });
  else if (e.key === sizeKey) update({ text: readSize() });
  else if (e.key === layoutKey) update({ chat: readLayout() });
  else if (e.key === densityKey) update({ rows: readDensity() });
  else if (e.key === null) update({ next: read(), color: readAccent(), text: readSize(), rows: readDensity(), chat: readLayout() });
});
