import type { MessageFilters } from "./types";

// The query, filters and depth to restore (rows in Saved, batches in full search)
// live only in this tab. Never store message previews.
type SearchPosition = { query: string; count: number; filters: MessageFilters };
const positions = new Map<string, SearchPosition>();

export function searchPosition(key: string): SearchPosition {
  return positions.get(key) ?? { query: "", count: 0, filters: {} };
}

export function rememberSearch(key: string, query: string, count: number, filters: MessageFilters = {}) {
  positions.delete(key);
  positions.set(key, { query, count, filters });
  if (positions.size > 10) positions.delete(positions.keys().next().value!);
}

// A thread opened from a result can point to text deep in a long message.
// Store that hint separately so browsing several hits doesn't evict the
// original search page. Copied links and new tabs only see the message ID.
const passages = new Map<string, { query: string; occurrence?: number }>();

export function rememberPassage(key: string, query: string, occurrence?: number) {
  passages.set(key, { query, occurrence });
  if (passages.size > 50) passages.delete(passages.keys().next().value!);
}

export function passageFor(key: string) {
  return passages.get(key);
}

export function forgetSearches() {
  passages.clear();
  positions.clear();
}
