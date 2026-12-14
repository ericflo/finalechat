import { messageExcerpt } from "../lib/messageExcerpt";
import { reportMidTurn, reportPart } from "../lib/reports";
import type { Message } from "../lib/types";
import type { ThreadItem } from "./ThreadSearch";

export type Exchange = { prompt: Message; text: string; reply?: Message; important: boolean };

function progress(m: Message) {
  return m.meta.kind === "relay_report" && reportMidTurn(m.meta);
}

export function exchanges(items: ThreadItem[]) {
  const result: Exchange[] = [];
  for (const item of items) {
    if (item.kind !== "message") continue;
    const m = item.m;
    if (m.sender === "user") {
      result.push({ prompt: m, text: messageExcerpt(m), important: m.importance === "important" });
      continue;
    }
    const row = result.at(-1);
    if (m.sender !== "agent" || !row) continue;
    // Use the newest progress update until the first answer. A split
    // report should still open with the beginning of its first part.
    if (!row.reply || (progress(row.reply) && (reportPart(m.meta)?.part ?? 1) === 1)) row.reply = m;
    if (m.importance === "important") row.important = true;
  }
  return result;
}

export function replyLabel(m: Message) {
  if (m.meta.kind !== "relay_report") return "Reply";
  if (m.meta.interrupted === true) return "Stopped";
  return progress(m) ? "Progress" : "Final";
}
