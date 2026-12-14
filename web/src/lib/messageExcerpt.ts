import { stripANSI } from "./markdown";
import { linkedQuote, quotePrefix } from "./reply";
import { reportPart, reportPreview, reportText } from "./reports";
import type { Message } from "./types";

export function messageExcerpt(m: Message) {
  const source = linkedQuote(m);
  let content = m.body;
  if (source) {
    const reply = content.slice(quotePrefix(source.quote).length).trim();
    if (reply || m.attachments?.length) content = reply;
  } else if (m.sender !== "user" && m.meta.kind === "relay_report") {
    content = reportPreview(reportText(content, reportPart(m.meta))).preview;
  }
  const text = stripANSI(content.slice(0, 640)).trim();
  if (!text) return m.attachments?.[0]?.filename || "Attachment";
  return m.format === "markdown" && m.meta.kind !== "relay_report" ? reportPreview(text).preview || text : text;
}
