import { serverNow, useNow } from "./time";
import type { Question, QuestionStatus } from "./types";

export const questionLabels: Record<QuestionStatus, string> = {
  pending: "Needs you", answered: "Answered", cancelled: "Withdrawn", expired: "Expired", dismissed: "Dismissed",
};

export const questionExpiry = (q: Question) => q.expires_at ? Date.parse(q.expires_at) : Infinity;

// Closed answers keep their status, even once their original deadline passes.
export function questionStatus(q: Question, now: number): QuestionStatus {
  return q.status === "pending" && questionExpiry(q) <= now ? "expired" : q.status;
}

/** The picker and history tick together as a pending deadline approaches. */
export function useQuestionClock(questions: Question[]) {
  const now = serverNow();
  const soon = questions.some(q => {
    if (q.status !== "pending") return false;
    const remaining = questionExpiry(q) - now;
    return remaining > 0 && remaining < 10 * 60 * 1000;
  });
  return useNow(soon ? 1000 : 30000);
}
