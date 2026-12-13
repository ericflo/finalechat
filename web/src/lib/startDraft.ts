// One unsent first message per tab. Retain the selected project with the
// text so a host going offline can't silently move the task to another one.
const key = "fc.newSession";

export interface StartDraft {
  owner: string;
  resourceId: string;
  text: string;
}

export function readStartDraft(owner: string): StartDraft | null {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (draft?.owner === owner && typeof draft.resourceId === "string" && draft.resourceId &&
        typeof draft.text === "string" && draft.text) return draft;
  } catch {
    // Storage may be unavailable or contain an old draft.
  }
  return null;
}

export function saveStartDraft(draft: StartDraft | null) {
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
    else sessionStorage.removeItem(key);
  } catch {
    // Editing and starting a session still work without storage.
  }
}
