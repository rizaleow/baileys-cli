import { profilePaths } from "../core/profile";

export type ClientOpts = { profile: string; baseUrl?: string; token?: string };

function baseAndInit(opts: ClientOpts): { url: string; init: RequestInit } {
  if (opts.baseUrl) {
    return {
      url: opts.baseUrl,
      init: opts.token ? { headers: { authorization: `Bearer ${opts.token}` } } : {},
    };
  }
  const { socketPath } = profilePaths(opts.profile);
  return { url: "http://localhost", init: { unix: socketPath } as RequestInit };
}

async function request<T>(
  opts: ClientOpts,
  path: string,
  init?: RequestInit & { json?: unknown },
): Promise<T> {
  const base = baseAndInit(opts);
  const body = init?.json !== undefined ? JSON.stringify(init.json) : init?.body;
  const headers: Record<string, string> = {
    ...(base.init.headers as Record<string, string> | undefined),
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (init?.json !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${base.url}${path}`, {
    ...base.init,
    ...init,
    headers,
    body,
  });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {}
  if (!res.ok) {
    const msg =
      (parsed as { error?: { message?: string } })?.error?.message ?? `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return parsed as T;
}

export const api = {
  health: (o: ClientOpts) => request<{ ok: boolean; connected: boolean }>(o, "/v1/health"),
  sendText: (o: ClientOpts, chat: string, text: string) =>
    request<{ id: string; chat: string }>(o, "/v1/messages", {
      method: "POST",
      json: { chat, text },
    }),
  sendMedia: (o: ClientOpts, chat: string, media: unknown) =>
    request<{ id: string; chat: string }>(o, "/v1/messages", {
      method: "POST",
      json: { chat, media },
    }),
  listMessages: (o: ClientOpts, chat: string, q: { since?: number; limit?: number } = {}) => {
    const usp = new URLSearchParams({ chat });
    if (q.since) usp.set("since", String(q.since));
    if (q.limit) usp.set("limit", String(q.limit));
    return request<{ messages: unknown[] }>(o, `/v1/messages?${usp}`);
  },
  listChats: (
    o: ClientOpts,
    q: { limit?: number; group?: boolean; dm?: boolean; search?: string } = {},
  ) => {
    const usp = new URLSearchParams();
    if (q.limit) usp.set("limit", String(q.limit));
    if (q.group) usp.set("group", "1");
    if (q.dm) usp.set("dm", "1");
    if (q.search) usp.set("search", q.search);
    return request<{ chats: unknown[] }>(o, `/v1/chats?${usp}`);
  },
  listContacts: (o: ClientOpts) => request<{ contacts: unknown[] }>(o, "/v1/contacts"),
  listGroups: (o: ClientOpts) => request<{ groups: unknown[] }>(o, "/v1/groups"),
  search: (o: ClientOpts, query: string, q: { chat?: string; since?: number } = {}) => {
    const usp = new URLSearchParams({ q: query });
    if (q.chat) usp.set("chat", q.chat);
    if (q.since) usp.set("since", String(q.since));
    return request<{ messages: unknown[] }>(o, `/v1/search?${usp}`);
  },
  queueAdd: (o: ClientOpts, body: unknown) =>
    request<{ id: number; deduped: boolean }>(o, "/v1/queue", { method: "POST", json: body }),
  queueList: (o: ClientOpts, status?: string) =>
    request<{ items: unknown[] }>(o, `/v1/queue${status ? `?status=${status}` : ""}`),
  queueCancel: (o: ClientOpts, id: number) =>
    request<{ cancelled: boolean }>(o, `/v1/queue/${id}`, { method: "DELETE" }),
};
