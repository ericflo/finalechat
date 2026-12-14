import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { onBookmarkChange, onMessageAdded, onMessageRemoved, useStore } from "./store";
import { compareTimestamps } from "./time";
import type { Message } from "./types";

const limit = 5;
function compare(a: Message, b: Message) {
  return compareTimestamps(a.created_at, b.created_at) || a.id.localeCompare(b.id);
}

// Never silently skip a gap. If a burst pushed the whole open window out
// of the preview, offer an explicit jump to the newest message instead.
export function previewArrival(snapshot: Message[], live: Message[]) {
  const end = snapshot.at(-1);
  const newest = live.at(-1);
  if (!end || !newest || end.id === newest.id || compare(end, newest) >= 0) return;
  const from = live.findIndex(m => m.id === end.id);
  return { message: from < 0 ? newest : live[from + 1]!, jump: from < 0 };
}

function latest(messages: Message[]) {
  const unique = new Map(messages.map(m => [m.id, m]));
  return Array.from(unique.values()).sort(compare).slice(-limit);
}

// Both the live tail and a reader's snapshot can outlive a bookmark
// change. Keep only states for messages already in that short window.
export function usePreviewRows(thread: string, initial: Message[] = []) {
  const [messages, setMessages] = useState(initial);
  useEffect(() => onBookmarkChange(change => {
    if (thread !== change.thread) return;
    setMessages(rows => rows.map(m => m.id === change.id ? { ...m, saved: change.saved } : m));
  }), [thread]);
  return [messages, setMessages] as const;
}

// A preview owns only its last few rows. Opening the full conversation
// still needs its own contiguous history, unread boundary and read receipt.
export function useRecentMessages(thread: string, { revision = 0, delay = 0 }: { revision?: number; delay?: number } = {}) {
  const [messages, setMessages] = usePreviewRows(thread);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const removed = new Set<string>();
    let arrivals: Message[] = [];
    let loading = true;
    const add = onMessageAdded(message => {
      if (message.thread_id !== thread || message.deleted || removed.has(message.id)) return;
      if (loading) arrivals = latest([...arrivals, message]);
      setMessages(old => latest([...old, message]));
    });
    const drop = onMessageRemoved((id, key) => {
      if (thread !== id) return;
      if (loading) removed.add(key);
      setMessages(old => old.filter(m => m.id !== key));
    });

    setState("loading");
    // Subscribe immediately. Skimming down the sidebar can cross many
    // rows in a single gesture, so fetch only after pausing on one.
    const timer = window.setTimeout(async () => {
      if (signal.aborted) return;
      try {
        const page = await api.listMessages(thread, { limit }, signal);
        if (signal.aborted) return;
        setMessages(latest([...page.messages, ...arrivals].filter(m =>
          m.thread_id === thread && !m.deleted && !removed.has(m.id))));
        setState("ready");
      } catch {
        if (!signal.aborted) setState("failed");
      } finally {
        loading = false;
        arrivals = [];
        removed.clear();
      }
    }, delay);
    return () => { clearTimeout(timer); controller.abort(); add(); drop(); };
  }, [thread, revision, delay, attempt]);
  return { messages, state, retry: () => setAttempt(n => n + 1) };
}

// A preview that stays open across a reconnect can miss events.
export function usePreviewRevision() {
  const [revision, setRevision] = useState(0);
  const connected = useStore(s => s.connection === "online");
  useEffect(() => {
    const resume = () => { if (!document.hidden) setRevision(n => n + 1); };
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, []);
  const wasOnline = useRef(connected);
  useEffect(() => {
    if (connected && !wasOnline.current) setRevision(n => n + 1);
    wasOnline.current = connected;
  }, [connected]);
  return [revision, setRevision] as const;
}
