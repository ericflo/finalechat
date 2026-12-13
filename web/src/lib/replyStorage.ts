// The old fc.draft.* namespace also contains connector choices and project
// paths. Only individual thread IDs can identify legacy Markdown drafts.
export const draftPrefix = "fc.draft.";
const currentPrefix = (owner: string) => `${draftPrefix}reply.${owner}.`;
const threadId = /^[a-zA-Z0-9_-]{1,100}$/;

export function readReplies(owner: string) {
  const replies = new Map<string, string>();
  const legacy = new Set<string>();
  const prefix = currentPrefix(owner);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(draftPrefix)) continue;
      if (key.startsWith(prefix)) {
        const id = key.slice(prefix.length);
        const text = localStorage.getItem(key);
        if (threadId.test(id) && text?.trim()) replies.set(id, text);
      } else {
        const id = key.slice(draftPrefix.length);
        if (id !== "starter" && threadId.test(id)) legacy.add(id);
      }
    }
  } catch {
    // Device storage can be blocked.
  }
  return { replies, legacy };
}

// Only call this for threads verified to belong to the signed-in user.
// If storage is full, keep the previous copy and still restore the text.
export function migrateReply(owner: string, id: string) {
  let text: string | null = null;
  try {
    text = localStorage.getItem(draftPrefix + id);
    const key = currentPrefix(owner) + id;
    if (text && localStorage.getItem(key) === null) localStorage.setItem(key, text);
    localStorage.removeItem(draftPrefix + id);
  } catch {
    // Leave the old key in place if writing the new one failed.
  }
  return text;
}

export function storeReply(owner: string, id: string, text: string) {
  try {
    const key = currentPrefix(owner) + id;
    if (text.trim()) localStorage.setItem(key, text);
    else localStorage.removeItem(key);
    localStorage.removeItem(draftPrefix + id);
  } catch {
    // A draft is still available in this tab without device storage.
  }
}
