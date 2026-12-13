import { useRef, useState } from "react";
import { eagentSessionId } from "../lib/inbox";
import { goBack, navigate } from "../lib/router";
import { toast, updateThread } from "../lib/store";
import type { Thread } from "../lib/types";
import { Avatar, CopyButton, Sheet } from "./Common";
import {
  IconArchive, IconBell, IconBellOff, IconBookmark, IconCalendar, IconChevron, IconClose, IconEdit,
  IconFolder, IconLink, IconPanel, IconQuestion, IconStop, IconTerminal, IconTrash,
} from "./Icons";
import { StarAction } from "./ThreadStar";
import "./thread-options.css";

type Props = {
  thread: Thread;
  onClose: () => void;
  onSwitch: () => void;
  onRename: () => void;
  onDelete: () => void;
  onDays?: () => void;
  onQuestions?: () => void;
  onFiles?: () => void;
  relay?: { label: string; open: () => void };
  stop?: { label: string; confirm: (action: "stop" | "archive") => void };
};

export function ThreadOptions({ thread, onClose, onSwitch, onRename, onDelete, onDays, onQuestions, onFiles, relay, stop }: Props) {
  const [manual, setManual] = useState<{ value: string; label: string } | null>(null);
  const manualField = useRef<HTMLInputElement>(null);
  const copyResult = (value: string, label: string) => (copied: boolean) => {
    if (copied) {
      setManual(null);
      return;
    }
    setManual({ value, label });
    requestAnimationFrame(() => manualField.current?.select());
  };
  const title = thread.title || thread.agent || "Thread";
  const { id, muted } = thread;
  const archived = !!thread.archived_at;
  const session = eagentSessionId(thread);
  const path = "/t/" + encodeURIComponent(id);
  const link = location.origin + path;
  const open = (action: () => void) => () => {
    onClose();
    action();
  };
  const toggleMute = () => {
    updateThread(id, { muted: !muted })
      .then(() => toast(muted ? "Notifications on for this thread" : "Thread muted", "success", {
        label: "Undo",
        onClick: () => void updateThread(id, { muted }).catch(e => toast(e.message, "error")),
      }))
      .catch(e => toast(e.message, "error"));
  };
  const toggleArchive = () => {
    updateThread(id, { archived: !archived })
      .then(() => {
        if (!archived && location.pathname === path) goBack("/");
        toast(archived ? "Thread restored" : "Thread archived", "info", {
          label: "Undo",
          onClick: () => void updateThread(id, { archived }).catch(e => toast(e.message, "error")),
        });
      })
      .catch(e => toast(e.message, "error"));
  };
  return (
    <Sheet label="Thread options" className="thread-options" onClose={onClose}>
      <div className="sheet-title">
        <Avatar name={thread.agent || title} small />
        <span dir="auto">{title}</span>
        <button type="button" className="icon-btn" aria-label="Close options" onClick={onClose}><IconClose /></button>
      </div>
      <div className="thread-shortcuts">
        <button type="button" aria-label="Switch threads" aria-description="Or hold the Back button" aria-haspopup="dialog" title="Switch threads · Or hold the Back button" onClick={open(onSwitch)}>
          <IconPanel aria-hidden /> Switch
        </button>
        <button type="button" aria-label="Saved messages" onClick={open(() => navigate(`/saved?thread=${encodeURIComponent(id)}`))}>
          <IconBookmark aria-hidden /> Saved
        </button>
        {onQuestions && (
          <button type="button" aria-label="Questions and answers" aria-haspopup="dialog" onClick={open(onQuestions)}>
            <IconQuestion aria-hidden /> Questions
          </button>
        )}
        {onFiles && (
          <button type="button" aria-label="Files and images" aria-haspopup="dialog" onClick={open(onFiles)}>
            <IconFolder aria-hidden /> Files
          </button>
        )}
      </div>
      <div className="thread-tools">
        <StarAction thread={thread} onClose={onClose} />
        <button type="button" className="item" onClick={open(onRename)}>
          <IconEdit /> Rename
        </button>
        <button type="button" className="item" onClick={open(toggleMute)}>
          {muted ? <IconBell /> : <IconBellOff />} {muted ? "Unmute" : "Mute notifications"}
        </button>
        <button type="button" className="item" onClick={open(toggleArchive)}>
          <IconArchive /> {archived ? "Unarchive" : "Archive"}
        </button>
        <CopyButton className="item" text={link} icon={<IconLink />} label="Copy thread link" showLabel onResult={copyResult(link, "thread link")} />
        <CopyButton className="item" text={id} label="Copy thread id" showLabel onResult={copyResult(id, "thread ID")} />
        {session && (
          <CopyButton className="item session-id" text={session} label="Copy eagent session ID" showLabel onResult={copyResult(session, "eagent session ID")} />
        )}
        {onDays && (
          <button type="button" className="item" aria-haspopup="dialog" onClick={open(onDays)}>
            <IconCalendar aria-hidden /> Jump to day
          </button>
        )}
      </div>
      {manual && (
        <label className="thread-manual-copy">
          Clipboard unavailable. Copy this {manual.label}.
          <input key={manual.label} type="text" readOnly value={manual.value}
            ref={manualField} onFocus={event => event.target.select()} />
        </label>
      )}
      {(relay || stop) && (
        <div className="thread-session-tools">
          {relay && (
            <button type="button" className="item" aria-haspopup="dialog" onClick={open(relay.open)}>
              <IconTerminal /> {relay.label} controls <IconChevron aria-hidden />
            </button>
          )}
          {stop && (
            <div className="thread-stops">
              <button type="button" className="item danger" onClick={open(() => stop.confirm("stop"))}>
                <IconStop /> {stop.label}
              </button>
              {!archived && (
                <button type="button" className="item danger" onClick={open(() => stop.confirm("archive"))}>
                  <IconArchive /> Stop and archive
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <button type="button" className="item danger thread-delete" onClick={open(onDelete)}>
        <IconTrash /> Delete thread
      </button>
    </Sheet>
  );
}
