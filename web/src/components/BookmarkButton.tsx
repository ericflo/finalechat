import { useEffect, useState } from "react";
import { navigate } from "../lib/router";
import { onBookmarkChange, saveMessage, toast } from "../lib/store";
import { IconBookmark } from "./Icons";

export function useBookmark(id: string, saved = false) {
  const [active, setActive] = useState(saved);
  useEffect(() => setActive(saved), [id, saved]);
  // The surrounding rows of a private message link may not be in the
  // thread store. Reflect saves from other tabs in those rows as well.
  useEffect(() => onBookmarkChange(change => {
    if (change.id === id) setActive(change.saved);
  }), [id]);

  return active;
}

export function BookmarkButton({ id, saved, onChoose, quiet }: {
  id: string; saved?: boolean; onChoose?: () => void; quiet?: boolean;
}) {
  const active = useBookmark(id, saved);
  const [busy, setBusy] = useState(false);
  const change = async (next: boolean) => {
    setBusy(true);
    try {
      // In a reader, the filled icon is immediate feedback. A toast
      // would cover the pager. Keep failures and Undo for removed rows.
      if (!await saveMessage(id, next) || quiet) return;
      if (next) {
        // Undo in Saved already restores the row. A second View action
        // would cover the list and reset its filters if pressed.
        const view = location.pathname === "/saved" ? undefined : { label: "View", onClick: () => navigate("/saved") };
        toast("Message saved", "success", view);
      } else {
        toast("Removed from saved messages", "success", { label: "Undo", onClick: () => void change(true) });
      }
    } catch {
      toast(next ? "Couldn’t save this message." : "Couldn’t remove this bookmark.", "error",
        { label: "Retry", onClick: () => void change(next) });
    } finally {
      setBusy(false);
    }
  };
  const label = active ? "Remove from saved messages" : "Save message";
  return (
    <button type="button" className={onChoose ? "item" : "message-action bookmark"} aria-pressed={active} aria-label={label}
      title={label} aria-busy={busy} aria-disabled={busy || undefined}
      onClick={() => { if (!busy) { onChoose?.(); void change(!active); } }}>
      <IconBookmark aria-hidden fill={active ? "currentColor" : "none"} />
      {onChoose && label}
    </button>
  );
}
