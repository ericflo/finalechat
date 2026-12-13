import { useState } from "react";
import { threadTitle } from "../lib/inbox";
import { draftPreview, useStore, type DraftPreview } from "../lib/store";
import type { Thread } from "../lib/types";
import { useUploadQueues } from "../lib/uploads";
import { Link, Sheet } from "./Common";
import { IconAlert, IconChevron, IconClose, IconEdit, IconQuestion } from "./Icons";
import "./inbox-drafts.css";

type Entry = DraftPreview & { thread: Thread; question?: string; prompt?: string };

export function InboxDrafts({ now }: { now: number }) {
  const [open, setOpen] = useState(false);
  const threads = useStore(s => s.threads);
  const drafts = useStore(s => s.drafts);
  const uploads = useUploadQueues();
  const answers = useStore(s => s.questionDrafts);
  const pending = useStore(s => s.pending);
  const entries: Entry[] = [];

  // Storage can also contain old replies and connector preferences.
  // Only surface replies with a thread in the current account.
  for (const id of new Set([...Object.keys(drafts), ...uploads.keys()])) {
    const thread = threads[id];
    if (!thread) continue;
    const preview = draftPreview(drafts[id], uploads.get(id) ?? []);
    if (preview && preview.kind !== "sending") entries.push({ thread, ...preview });
  }
  for (const q of pending) {
    const thread = threads[q.thread_id];
    const answer = answers[q.id];
    if (!thread || !answer || answer.action || (q.expires_at && Date.parse(q.expires_at) <= now)) continue;
    const text = [...answer.selected, answer.text.trim()].filter(Boolean).join(" · ");
    if (text) entries.push({ thread, question: q.id, prompt: q.prompt, label: "Answer", kind: "draft", text });
  }

  // An ordinary lone draft already has a preview in the list. Keep an
  // open sheet mounted if a live event resolves the last question.
  const failures = entries.filter(entry => entry.kind === "failed").length;
  if (!open && entries.length < 2 && !failures && !entries[0]?.thread.archived_at) return null;
  entries.sort((a, b) => Number(b.kind === "failed") - Number(a.kind === "failed") ||
    b.thread.last_activity_at.localeCompare(a.thread.last_activity_at));
  return (
    <>
      <button type="button" className="drafts-link" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <IconEdit aria-hidden />
        <span>{entries.length} {entries.length === 1 ? "draft" : "drafts"}</span>
        {failures > 0 && <span className="drafts-failed"><IconAlert aria-hidden />{failures} failed</span>}
        <IconChevron aria-hidden />
      </button>
      {open && (
        <Sheet className="inbox-drafts" label="Drafts" onClose={() => setOpen(false)}>
          <div className="sheet-title">
            Drafts
            <button type="button" className="icon-btn" aria-label="Close drafts" onClick={() => setOpen(false)}><IconClose /></button>
          </div>
          {!entries.length ? <p role="status">No drafts left.</p> : (
            <>
              {entries.map(({ thread, question, prompt, label, text, kind }) => (
                <Link key={question ? `q-${question}` : thread.id} className="draft-choice"
                  href={`/t/${thread.id}${question ? `?q=${question}` : ""}`}>
                  <span>
                    <span className="draft-choice-title">
                      <strong dir="auto">{threadTitle(thread)}</strong>
                      {thread.archived_at && <span className="pill muted">Archived</span>}
                    </span>
                    {prompt && <bdi className="draft-prompt">{prompt}</bdi>}
                    <span className="draft-choice-line" data-kind={question ? "answer" : kind}>
                      {kind === "failed" ? <IconAlert aria-hidden /> : question ? <IconQuestion aria-hidden /> : <IconEdit aria-hidden />}
                      {(question || kind !== "draft") && <b>{label}</b>}
                      <bdi>{text}</bdi>
                    </span>
                  </span>
                  <IconChevron aria-hidden />
                </Link>
              ))}
              <p>Replies are saved on this device. Files and unfinished answers stay in this tab.</p>
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
