import { useSyncExternalStore } from "react";
import { api } from "./api";
import type { Attachment } from "./types";

export interface PendingUpload {
  key: string;
  file: File;
  progress: number;
  attachment: Attachment | null;
  error: string | null;
}

// A draft belongs to its thread, even while the composer is unmounted.
// File handles and pending attachment IDs stay in this tab, never on disk.
let queues = new Map<string, PendingUpload[]>();
const jobs = new Map<string, AbortController>();
const empty: PendingUpload[] = [];
const listeners = new Set<() => void>();
let nextKey = 0;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useDraftUploads(thread: string) {
  return useSyncExternalStore(subscribe, () => queues.get(thread) ?? empty);
}

export function useUploadQueues(): ReadonlyMap<string, PendingUpload[]> {
  return useSyncExternalStore(subscribe, () => queues);
}

function publish(thread: string, uploads: PendingUpload[]) {
  queues = new Map(queues);
  if (uploads.length) queues.set(thread, uploads);
  else queues.delete(thread);
  for (const listener of listeners) listener();
}

export function removeUploads(thread: string, keys: Set<string>) {
  const uploads = queues.get(thread);
  if (!uploads) return;
  for (const upload of uploads) {
    if (!keys.has(upload.key)) continue;
    jobs.get(upload.key)?.abort();
    jobs.delete(upload.key);
  }
  publish(thread, uploads.filter(u => !keys.has(u.key)));
}

export function forgetUploads(threads: Iterable<string> = queues.keys()) {
  for (const thread of threads) {
    const uploads = queues.get(thread);
    if (uploads) removeUploads(thread, new Set(uploads.map(u => u.key)));
  }
}

export function addUpload(thread: string, file: File) {
  const key = String(++nextKey);
  publish(thread, [...(queues.get(thread) ?? []), { key, file, progress: 0, attachment: null, error: null }]);
  void upload(thread, key);
}

export async function upload(thread: string, key: string) {
  const item = queues.get(thread)?.find(u => u.key === key);
  if (!item || item.attachment || jobs.has(key)) return;
  const controller = new AbortController();
  jobs.set(key, controller);
  const patch = (change: Partial<PendingUpload>) => {
    const list = queues.get(thread);
    if (!list || controller.signal.aborted) return;
    publish(thread, list.map(u => u.key === key ? { ...u, ...change } : u));
  };
  if (item.error) patch({ error: null, progress: 0 });
  try {
    const attachment = await api.uploadAttachment(thread, item.file, progress => patch({ progress }), controller.signal);
    if (controller.signal.aborted) return;
    patch({ attachment, progress: 1 });
    // Unattached uploads are pruned after a day. Retain the original file
    // for an explicit retry if the user leaves the tab open that long.
    const expiry = window.setTimeout(() => {
      jobs.delete(key);
      patch({ attachment: null, error: "Upload expired. Retry to attach this file." });
    }, 24 * 60 * 60 * 1000);
    controller.signal.addEventListener("abort", () => window.clearTimeout(expiry), { once: true });
  } catch (error) {
    jobs.delete(key);
    patch({ error: error instanceof Error ? error.message : "Upload failed." });
  }
}
