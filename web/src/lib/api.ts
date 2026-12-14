import type {
  APIToken,
  Attachment,
  AuthStatus,
  Counts,
  LiveSession,
  Me,
  Message,
  MessageFilters,
  MessageHit,
  MessengerStatus,
  SavedMessage,
  PushSubscriptionInfo,
  Question,
  Settings,
  Thread,
  User,
} from "./types";
import { clientCapsMeta, routingMeta, type MessageRouting } from "./clientCaps";

export class APIError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function request<T>(method: string, path: string, body?: unknown, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
      ...init,
    });
  } catch {
    // fetch rejects only for transport failures; say so in plain words.
    throw new APIError(0, "network", "You're offline.");
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new APIError(res.status, err?.code ?? "http_error", err?.message ?? `Request failed (${res.status})`);
  }
  return data as T;
}

const base = "/api/v1";

export const api = {
  version: (signal: AbortSignal) => request<{ version: string }>("GET", "/version", undefined, { cache: "no-store", signal }),
  authStatus: () => request<AuthStatus>("GET", `${base}/auth/status`),
  liveSessions: () => request<{ sessions: LiveSession[] }>("GET", `${base}/live-sessions`),
  register: (input: { email: string; password: string; display_name?: string; invite_code?: string }) =>
    request<{ user: User }>("POST", `${base}/auth/register`, input),
  login: (input: { email: string; password: string }) => request<{ user: User }>("POST", `${base}/auth/login`, input),
  logout: () => request<{ ok: true }>("POST", `${base}/auth/logout`, {}),

  me: () => request<Me>("GET", `${base}/me`),
  updateMe: (input: { display_name?: string; current_password?: string; new_password?: string }) =>
    request<{ user: User }>("PATCH", `${base}/me`, input),
  deleteMe: (password: string) => request<{ ok: true }>("DELETE", `${base}/me`, { password }),
  updateSettings: (input: Partial<Settings>) => request<{ settings: Settings }>("PATCH", `${base}/settings`, input),
  counts: () => request<{ counts: Counts }>("GET", `${base}/counts`),

  listTokens: () => request<{ tokens: APIToken[] }>("GET", `${base}/tokens`),
  createToken: (name: string) => request<{ token: APIToken; secret: string }>("POST", `${base}/tokens`, { name }),
  revokeToken: (id: string) => request<{ ok: true }>("DELETE", `${base}/tokens/${id}`),

  listThreads: (params: { archived?: boolean; starred?: boolean; cursor?: string; q?: string; limit?: number } = {}, signal?: AbortSignal) => {
    const qs = new URLSearchParams();
    if (params.archived) qs.set("archived", "1");
    if (params.starred) qs.set("starred", "1");
    if (params.cursor) qs.set("cursor", params.cursor);
    if (params.q) {
      qs.set("q", params.q);
      qs.set("session_fields", "1");
    }
    if (params.limit) qs.set("limit", String(params.limit));
    const suffix = qs.toString() ? `?${qs}` : "";
    return request<{ threads: Thread[]; next_cursor?: string }>("GET", `${base}/threads${suffix}`, undefined, { signal });
  },
  lookupThreads: (ids: string[], signal: AbortSignal) =>
    request<{ threads: Thread[] }>("POST", `${base}/threads/lookup`, { ids }, { signal }),
  getThread: (id: string) => request<{ thread: Thread }>("GET", `${base}/threads/${id}`),
  retryRelayMessage: (id: string, target: string) =>
    request<{ message: Message; thread: Thread; created: boolean }>("POST", `${base}/messages/${id}/retry`, { target }),
  setMessageSaved: (id: string, saved: boolean) =>
    request<{ message_id: string; thread_id: string; saved: boolean }>("PUT", `${base}/messages/${encodeURIComponent(id)}/saved`, { saved }),
  searchMessages: (q: string, filters: MessageFilters, cursor: string | undefined, signal: AbortSignal, thread?: string) =>
    request<{ messages: MessageHit[]; next_cursor?: string; searched_through?: string; thread_id?: string }>(
      "POST", `${base}/messages/search`, { q, ...filters, cursor, thread_id: thread }, { signal }),
  savedMessages: (thread: string | null, query: string, filters: MessageFilters, cursor: string | undefined, signal: AbortSignal, limit = 40) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (thread) params.set("thread_id", thread);
    if (query) params.set("q", query);
    if (filters.from) params.set("from", filters.from);
    if (filters.with_files) params.set("with_files", "1");
    if (cursor) params.set("cursor", cursor);
    return request<{ messages: SavedMessage[]; next_cursor?: string }>("GET", `${base}/saved-messages?${params}`, undefined, { signal });
  },
  getMessage: (id: string, signal?: AbortSignal) => request<{ message: Message }>("GET", `${base}/messages/${encodeURIComponent(id)}`, undefined, { signal }),
  updateThread: (id: string, patch: { title?: string; agent?: string; archived?: boolean; muted?: boolean; starred?: boolean; description?: string; summary?: string }) =>
    request<{ thread: Thread }>("PATCH", `${base}/threads/${id}`, patch),
  deleteThread: (id: string) => request<{ ok: true }>("DELETE", `${base}/threads/${id}`),
  bulkThreads: (input: { ids: string[]; archived?: boolean; muted?: boolean; mark_read?: true; delete?: true }) =>
    request<{ threads: Thread[]; deleted: string[] }>("POST", `${base}/threads/bulk`, input),
  markRead: (id: string) => request<{ thread: Thread }>("POST", `${base}/threads/${id}/read`, {}),
  markUnread: (id: string, message?: string) =>
    request<{ thread: Thread }>("POST", `${base}/threads/${id}/unread`, { message_id: message }),

  listMessages: (threadId: string, params: { before?: string; after?: string; limit?: number; tombstones?: false } = {}, signal?: AbortSignal) => {
    const qs = new URLSearchParams();
    if (params.before) qs.set("before", params.before);
    if (params.after) qs.set("after", params.after);
    if (params.tombstones === false) qs.set("tombstones", "false");
    qs.set("limit", String(params.limit ?? 100));
    return request<{ messages: Message[]; has_more: boolean; anchor_unknown?: boolean }>("GET", `${base}/threads/${threadId}/messages?${qs}`, undefined, { signal });
  },
  sharedAttachments: (threadId: string, params: { kind: "" | Attachment["kind"]; query: string; cursor?: string }, signal: AbortSignal) => {
    const qs = new URLSearchParams();
    if (params.kind) qs.set("kind", params.kind);
    if (params.query) qs.set("q", params.query);
    if (params.cursor) qs.set("cursor", params.cursor);
    return request<{ attachments: Attachment[]; next_cursor?: string }>("GET", `${base}/threads/${threadId}/attachments?${qs}`, undefined, { signal });
  },
  sendMessage: (threadId: string, body: string, attachments: string[] = [], clientKey?: string, routing?: MessageRouting, replyTo?: string) => {
    // Declares the eagent capability handshake (v1), and in a relay thread
    // who the message is for and when, if the user chose; omitted entirely
    // when there is nothing to say, so the send is unchanged.
    const caps = clientCapsMeta();
    const routed = routingMeta(routing);
    const source = replyTo ? { "finalechat.reply_to": replyTo } : undefined;
    const meta = caps || routed || source ? { ...caps, ...routed, ...source } : undefined;
    return request<{ message: Message; thread: Thread; created?: boolean }>("POST", `${base}/threads/${threadId}/messages`, {
      body,
      format: "markdown",
      sender: "user",
      attachments,
      client_key: clientKey,
      ...(meta ? { meta } : {}),
    });
  },
  /** Uploads one file as a pending attachment; progress is reported in 0..1. */
  uploadAttachment: (threadId: string, file: File, onProgress?: (fraction: number) => void, signal?: AbortSignal) =>
    new Promise<Attachment>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${base}/threads/${threadId}/attachments`);
      xhr.setRequestHeader("Accept", "application/json");
      xhr.withCredentials = true;
      const abort = () => xhr.abort();
      signal?.throwIfAborted();
      signal?.addEventListener("abort", abort, { once: true });
      xhr.onloadend = () => signal?.removeEventListener("abort", abort);
      xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && onProgress) onProgress(ev.loaded / ev.total);
      };
      xhr.onerror = () => reject(new APIError(0, "network", "Upload failed. Check your connection."));
      xhr.onload = () => {
        let data: { attachments?: Attachment[]; error?: { code?: string; message?: string } } | null = null;
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          data = null;
        }
        if (xhr.status >= 200 && xhr.status < 300 && data?.attachments?.[0]) resolve(data.attachments[0]);
        else reject(new APIError(xhr.status, data?.error?.code ?? "http_error", data?.error?.message ?? `Upload failed (${xhr.status})`));
      };
      const form = new FormData();
      form.append("file", file, file.name || "upload");
      xhr.send(form);
    }),

  getQuestion: (id: string, signal?: AbortSignal) => request<{ question: Question }>("GET", `${base}/questions/${encodeURIComponent(id)}`, undefined, { signal }),
  listThreadQuestions: (threadId: string) => request<{ questions: Question[] }>("GET", `${base}/threads/${threadId}/questions`),
  listPendingQuestions: () => request<{ questions: Question[] }>("GET", `${base}/questions?status=pending&attention=true`),
  answerQuestion: (id: string, answer: { selected: string[]; text?: string }) => {
    // Same handshake capsule as sendMessage; the server carries it onto the
    // transcript message it synthesizes for the answer.
    const caps = clientCapsMeta();
    return request<{ question: Question; message: Message; thread: Thread }>(
      "POST",
      `${base}/questions/${id}/answer`,
      { ...answer, ...(caps ? { meta: caps } : {}) },
    );
  },
  dismissQuestion: (id: string) => request<{ question: Question }>("POST", `${base}/questions/${id}/dismiss`, {}),

  vapid: () => request<{ enabled: boolean; public_key: string }>("GET", `${base}/push/vapid`),
  subscribePush: (sub: PushSubscriptionJSON) => request<{ subscription: PushSubscriptionInfo }>("POST", `${base}/push/subscriptions`, sub),
  unsubscribePush: (endpoint: string) => request<{ ok: true }>("DELETE", `${base}/push/subscriptions`, { endpoint }),
  listPushSubscriptions: () => request<{ subscriptions: PushSubscriptionInfo[] }>("GET", `${base}/push/subscriptions`),
  testPushDevice: (id: string) => request<{ ok: true; devices: number }>("POST", `${base}/push/subscriptions/${encodeURIComponent(id)}/test`, {}),
  testPush: () => request<{ ok: true; devices: number }>("POST", `${base}/push/test`, {}),

  messenger: () => request<MessengerStatus>("GET", `${base}/messenger`),
  messengerCode: () => request<{ code: string; expires_at: string; page_url: string }>("POST", `${base}/messenger/code`, {}),
  messengerUnlink: () => request<{ ok: true }>("DELETE", `${base}/messenger`),
};
