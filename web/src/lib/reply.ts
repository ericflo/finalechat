import type { MessageRouting } from "./clientCaps";
import type { PendingUpload } from "./uploads";

// Keep the exact outgoing contents for a retry, even if the composer
// already contains the user's next message. This snapshot is tab-local.
export interface ReplyAttempt {
  key: string;
  body: string;
  target: string;
  recipient: string;
  routing?: MessageRouting;
  files: { key: string; id: string; name: string }[];
  summary: string;
  error?: string;
  dismissed?: boolean;
}

export type RetryState = "same" | "edited" | "recipient" | "missing-file";

export function retryState(attempt: ReplyAttempt, target: string, routing: MessageRouting | undefined,
  text: string, uploads: PendingUpload[]): RetryState {
  if (attempt.target !== target || attempt.routing?.route !== routing?.route ||
    attempt.routing?.delivery !== routing?.delivery) return "recipient";
  // Never retry a removed or expired file, even if the user has
  // selected another one with the same name.
  const matches = (file: ReplyAttempt["files"][number], item: PendingUpload) =>
    item.key === file.key && item.attachment?.id === file.id;
  if (attempt.files.some(file => !uploads.some(item => matches(file, item)))) return "missing-file";
  if (attempt.body !== text.trim() || attempt.files.length !== uploads.length ||
    !attempt.files.every((file, i) => matches(file, uploads[i]!))) return "edited";
  return "same";
}

export function quotePrefix(quote: string) {
  return quote ? `> ${quote}\n\n` : "";
}

export function replySummary(text: string, uploads: PendingUpload[]) {
  const files = uploads.length === 1 ? uploads[0]!.file.name : uploads.length ? `${uploads.length} files` : "";
  const excerpt = Array.from(text.trim().slice(0, 640)).slice(0, 320).join("");
  return [files, excerpt].filter(Boolean).join(" · ");
}
