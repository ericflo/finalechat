import { useMemo } from "react";

/** Literal Unicode text, reusable across tests and excerpts without a mutable cursor. */
export function useSearchPattern(term: string) {
  return useMemo(() => term ? new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu") : null, [term]);
}
