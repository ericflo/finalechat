import { stripANSI } from "./markdown";
import { reportPart, reportPreview, reportText } from "./reports";
import type { Message } from "./types";

export function messageExcerpt(m: Message) {
  // A quoted reply should be recognizable by the words the reader wrote.
  const content = m.sender === "user" ? m.body.replace(/^> [^\n]+\n\n/, "").trim() || m.body
    : m.meta.kind === "relay_report" ? reportPreview(reportText(m.body, reportPart(m.meta))).preview : m.body;
  return stripANSI(content.slice(0, 640)).trim() || m.attachments?.[0]?.filename || "Attachment";
}
