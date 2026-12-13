import { useEffect, useMemo, useRef, useState } from "react";
import { threadSummary, type InboxView } from "./inbox";
import { historyEntryKey } from "./router";
import { loadMoreThreads, searchThreads, useStore } from "./store";
import type { Thread } from "./types";

// Restore search on Back without putting private search terms in the page URL or local storage.
let lastSearch: { key: string; user: string; query: string } | undefined;
type SearchResult = { query: string; hits: Awaited<ReturnType<typeof searchThreads>> | null };

export function useInboxSearch(all: Thread[], view: InboxView) {
  const user = useStore((s) => s.user && s.user.id);
  const [query, setQuery] = useState(() =>
    lastSearch?.key === historyEntryKey() && lastSearch.user === user ? lastSearch.query : "",
  );
  const [result, setResult] = useState<SearchResult | null>(null);
  const [loadingPage, setLoadingPage] = useState(false);
  const [pageFailed, setPageFailed] = useState(false);
  const scope = useRef<AbortController | null>(null);
  const archived = view === "archived";
  const archiveReady = useStore(s => s.archivedLoaded);
  const cursor = useStore(s => archived ? s.archivedCursor : s.inboxCursor);
  const searchInput = useRef<HTMLInputElement>(null);
  const term = query.trim();
  const searching = term.length > 0;
  const searchDone = result?.query === term;
  useEffect(() => {
    lastSearch = user && term ? { key: historyEntryKey(), user, query } : undefined;
  }, [query, term, user, view]);

  // A search covers both lists, so changing its filter does not refetch
  // the first page. Leaving that query cancels subsequent pages too.
  const browseArchive = !searching && archived;
  useEffect(() => {
    setResult(null);
    setLoadingPage(false);
    setPageFailed(false);
    const controller = new AbortController();
    scope.current = controller;
    const { signal } = controller;
    let timer: number | undefined;
    if (term) {
      timer = window.setTimeout(async () => {
        const hits = await searchThreads(term, signal).catch(() => null);
        if (!signal.aborted) {
          setResult({ query: term, hits });
          setPageFailed(!hits);
        }
      }, 250);
    } else if (browseArchive && !archiveReady) {
      void loadMoreThreads(true, signal).catch(() => { if (!signal.aborted) setPageFailed(true); });
    }
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [term, browseArchive, archiveReady, user]);

  const loadNext = async () => {
    const signal = scope.current?.signal;
    if (!signal || signal.aborted || loadingPage) return;
    setLoadingPage(true);
    setPageFailed(false);
    try {
      if (term) {
        const hits = await searchThreads(term, signal, result?.hits ?? undefined);
        if (!signal.aborted) setResult({ query: term, hits });
      } else {
        await loadMoreThreads(archived, signal);
      }
    } catch {
      if (!signal.aborted) setPageFailed(true);
    } finally {
      if (!signal.aborted) setLoadingPage(false);
    }
  };

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      if (!searchInput.current || document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      searchInput.current.focus();
      searchInput.current.select();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  // A literal pattern for both filtering and marking visible text. The server
  // can also match text using the database's case folding rules.
  const match = useMemo(() => term ? new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu") : null, [term]);
  const matches = useMemo(() => {
    if (!match) return all;
    const hits = searchDone ? result.hits?.ids : undefined;
    return all.filter((t) =>
      hits?.has(t.id) || match.test(t.title) || match.test(t.agent) ||
      match.test(t.preview) || match.test(threadSummary(t)) || match.test(t.external_id ?? ""),
    );
  }, [all, match, result, searchDone]);

  const more = searching ? searchDone && !!(result.hits?.active || result.hits?.archived) : !!cursor;
  const archivePending = browseArchive && !archiveReady && !pageFailed && !loadingPage;
  const status = !searchDone ? "Searching…"
    : !result.hits ? "Only loaded threads"
    : more ? "More available"
    : view === "all" ? "Includes archived"
    : "";
  return { query, setQuery, searchInput, term, searching, searchDone, match, matches, status, more, archivePending, loadNext, loadingPage, pageFailed };
}
