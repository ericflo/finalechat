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

export function forgetSearches() {
  positions.clear();
}
