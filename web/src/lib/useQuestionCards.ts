import { useMemo, useState } from "react";
import type { Question } from "./types";

type Reading = {
  active: string;
  visible: string[];
  known: Set<string>;
};

// The stream prepends each new question. Keep the cards the reader is
// using mounted in the same order, even when only two are visible.
export function useQuestionCards(pending: Question[]) {
  const [expanded, setExpanded] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const { visible, arrivals } = useMemo(() => {
    if (!reading || !pending.some(q => q.id === reading.active)) {
      return { visible: expanded ? pending : pending.slice(0, 2), arrivals: [] };
    }
    // Use fresh question objects. A resolved question must drop out even
    // if its card was visible when the user began an answer.
    const rest = new Map(pending.map(q => [q.id, q]));
    const ordered: Question[] = [];
    for (const id of reading.visible) {
      const q = rest.get(id);
      if (q) ordered.push(q);
      rest.delete(id);
    }
    ordered.push(...rest.values());
    return {
      visible: expanded ? ordered : ordered.slice(0, 2),
      arrivals: expanded ? [] : ordered.slice(2).filter(q => !reading.known.has(q.id)),
    };
  }, [pending, expanded, reading]);

  function hold(target: EventTarget) {
    const active = target instanceof Element && target.closest<HTMLElement>("[data-question-id]")?.dataset.questionId;
    if (!active || active === reading?.active) return;
    setReading({
      active, visible: visible.map(q => q.id),
      known: reading && arrivals.length ? reading.known : new Set(pending.map(q => q.id)),
    });
  }

  return {
    visible, arrivals, expanded, hold,
    release: () => setReading(null),
    expand: () => setExpanded(true),
    showFewer: () => {
      setReading(null);
      setExpanded(false);
    },
  };
}
