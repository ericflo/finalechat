import { useEffect, useState } from "react";
import { navigate } from "../lib/router";
import { onBookmarkChange, saveMessage, toast } from "../lib/store";
import { IconBookmark } from "./Icons";

export function BookmarkButton({ id, saved = false }: { id: string; saved?: boolean }) {
  const [active, setActive] = useState(saved);
  const [busy, setBusy] = useState(false);
  useEffect(() => setActive(saved), [id, saved]);
  // The surrounding rows of a private message link may not be in the
  // thread store. Reflect saves from other tabs in those rows as well.
  useEffect(() => onBookmarkChange(change => {
    if (change.id === id) setActive(change.saved);
  }), [id]);

  const change = async (next: boolean) => {
    setBusy(true);
    try {
      if (!await saveMessage(id, next)) return;
      toast(next ? "Message saved" : "Removed from saved messages", "success", next
        ? { label: "View", onClick: () => navigate("/saved") }
        : { label: "Undo", onClick: () => void change(true) });
    } catch {
      toast(next ? "Couldn’t save this message." : "Couldn’t remove this bookmark.", "error",
        { label: "Retry", onClick: () => void change(next) });
    } finally {
      setBusy(false);
    }
  };
  const label = active ? "Remove from saved messages" : "Save message";
  return (
    <button type="button" className="message-action bookmark" aria-pressed={active} aria-label={label}
      title={label} aria-busy={busy} disabled={busy} onClick={() => void change(!active)}>
      <IconBookmark aria-hidden fill={active ? "currentColor" : "none"} />
    </button>
  );
}
