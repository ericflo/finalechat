// Restore recent searches within this tab. Only the query and the number
// of rows to request survive navigation. Never store message previews.
type SearchPosition = { query: string; count: number };
const positions = new Map<string, SearchPosition>();

export function searchPosition(key: string): SearchPosition {
  return positions.get(key) ?? { query: "", count: 0 };
}

export function rememberSearch(key: string, query: string, count: number) {
  positions.delete(key);
  positions.set(key, { query, count });
  if (positions.size > 10) positions.delete(positions.keys().next().value!);
}

export function forgetSearches() {
  positions.clear();
}
