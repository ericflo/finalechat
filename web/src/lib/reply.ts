import type { MessageRouting } from "./clientCaps";
import type { Message } from "./types";
import type { PendingUpload } from "./uploads";

// Keep the exact outgoing contents for a retry, even if the composer
// already contains the user's next message. This snapshot is tab-local.
export interface ReplyAttempt {
  key: string;
  body: string;
  target: string;
  recipient: string;
  routing?: MessageRouting;
  replyTo?: string;
  files: { key: string; id: string; name: string }[];
  summary: string;
  error?: string;
  dismissed?: boolean;
}

export type RetryState = "same" | "edited" | "recipient" | "missing-file";

export function retryState(attempt: ReplyAttempt, target: string, routing: MessageRouting | undefined,
  text: string, uploads: PendingUpload[], replyTo?: string): RetryState {
  if (attempt.target !== target || attempt.routing?.route !== routing?.route ||
    attempt.routing?.delivery !== routing?.delivery) return "recipient";
  // Never retry a removed or expired file, even if the user has
  // selected another one with the same name.
  const matches = (file: ReplyAttempt["files"][number], item: PendingUpload) =>
    item.key === file.key && item.attachment?.id === file.id;
  if (attempt.files.some(file => !uploads.some(item => matches(file, item)))) return "missing-file";
  if (attempt.replyTo !== replyTo || attempt.body !== text.trim() || attempt.files.length !== uploads.length ||
    !attempt.files.every((file, i) => matches(file, uploads[i]!))) return "edited";
  return "same";
}

export function quotePrefix(quote: string) {
  return quote ? `> ${quote}\n\n` : "";
}

export interface LinkedQuote {
  quote: string;
  replyTo: string;
}

export function validSource(id: unknown): id is string {
  return typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
}

// A Markdown blockquote alone is never evidence of a reply. Render the
// excerpt as the same plain text selected in the source, even for code.
export function linkedQuote(m: Message): LinkedQuote | undefined {
  if (m.sender !== "user" || m.origin !== "session" || m.format !== "markdown") return;
  const replyTo = m.meta["finalechat.reply_to"];
  if (!validSource(replyTo) || replyTo === m.id) return;
  const quote = /^> ([^\n]+)(?:\n\n|$)/.exec(m.body)?.[1];
  if (quote) return { quote, replyTo };
}

export function replySummary(text: string, uploads: PendingUpload[]) {
  const files = uploads.length === 1 ? uploads[0]!.file.name : uploads.length ? `${uploads.length} files` : "";
  const excerpt = Array.from(text.trim().slice(0, 640)).slice(0, 320).join("");
  return [files, excerpt].filter(Boolean).join(" · ");
}
