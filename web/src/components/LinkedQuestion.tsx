import { useEffect, useMemo, useState } from "react";
import { api, APIError } from "../lib/api";
import { navigate } from "../lib/router";
import type { Question } from "../lib/types";
import { Spinner } from "./Common";
import { IconClose, IconQuestion } from "./Icons";
import "./linked-question.css";

type Lookup = { thread: string; id: string; result: Question | "failed" | "missing" };

// The opening page includes the most recent 500 questions. A notification
// or copied link can be older. Keep this extra row local to the link so
// a later stream event or successful answer always takes precedence.
export function useLinkedQuestion(thread: string, selected: string | null, recent: Question[] | undefined) {
  const id = selected && recent && !recent.some(q => q.id === selected) ? selected : null;
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setLookup(null);
    if (!id) return;
    const controller = new AbortController();
    const finish = (result: Lookup["result"]) => {
      if (!controller.signal.aborted) setLookup({ thread, id, result });
    };
    void api.getQuestion(id, controller.signal).then(({ question }) => {
      finish(question?.id === id && question.thread_id === thread ? question : "missing");
    }).catch(error => {
      finish(error instanceof APIError && [400, 403, 404].includes(error.status) ? "missing" : "failed");
    });
    return () => controller.abort();
  }, [thread, id, attempt]);

  const result = lookup?.id === id && lookup.thread === thread ? lookup.result : null;
  const questions = useMemo(() => recent && result && typeof result === "object" ? [result, ...recent] : recent, [recent, result]);
  const notice = id && (!result || typeof result === "string") ? (
    <div className="linked-question-state">
      {result ? <IconQuestion aria-hidden /> : <Spinner />}
      <span role="status">{result === "missing" ? "This question isn’t available in this thread."
        : result === "failed" ? "Couldn’t load the linked question." : "Loading linked question…"}</span>
      {result === "failed" && <button type="button" className="btn small" onClick={() => setAttempt(n => n + 1)}>Retry</button>}
      <button type="button" className="icon-btn" aria-label="Close question link" onClick={() => {
        const url = new URL(location.href);
        url.searchParams.delete("q");
        navigate(url.pathname + url.search, { replace: true, transition: false });
      }}><IconClose /></button>
    </div>
  ) : null;
  return { questions, notice };
}
