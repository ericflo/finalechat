import { useRef, useState } from "react";
import { eagentSessionId } from "../lib/inbox";
import type { Thread } from "../lib/types";
import { CopyButton } from "./Common";
import { IconLink } from "./Icons";
import "./thread-options.css";

// Keep inbox and conversation shortcuts consistent. A denied clipboard
// write leaves a selectable value in the sheet that requested the copy.
export function ThreadCopies({ thread, includeThreadId }: { thread: Thread; includeThreadId?: boolean }) {
  const [manual, setManual] = useState<{ value: string; label: string } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const session = eagentSessionId(thread);
  const link = location.origin + "/t/" + encodeURIComponent(thread.id);
  const result = (value: string, label: string) => (copied: boolean) => {
    setManual(copied ? null : { value, label });
    if (!copied) requestAnimationFrame(() => field.current?.select());
  };
  return (
    <>
      <CopyButton className="item" text={link} icon={<IconLink />} label="Copy thread link" showLabel onResult={result(link, "thread link")} />
      {includeThreadId && (
        <CopyButton className="item" text={thread.id} label="Copy thread id" showLabel onResult={result(thread.id, "thread ID")} />
      )}
      {session && (
        <CopyButton className="item session-id" text={session} label="Copy eagent session ID" onResult={result(session, "eagent session ID")}>
          <span>eagent session ID <bdi>{session}</bdi></span>
        </CopyButton>
      )}
      {manual && (
        <label className="thread-manual-copy">
          Clipboard unavailable. Copy this {manual.label}.
          <input key={manual.label} type="text" readOnly value={manual.value}
            ref={field} onFocus={event => event.target.select()} />
        </label>
      )}
    </>
  );
}
