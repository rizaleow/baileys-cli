import type { BWADb } from "../core/db/client";
import { listChats } from "../core/db/queries/chats";
import { listContacts } from "../core/db/queries/contacts";
import { listGroups } from "../core/db/queries/groups";
import { listMessages, searchMessages } from "../core/db/queries/messages";
import { cancelQueueItem, enqueue, listQueue } from "../core/db/queries/queue";
import type { QueuePayload } from "../core/scheduler";
import { type MediaInput, normalizeJid, resolveJid, sendMedia, sendText } from "../core/send";
import type { SocketRuntime } from "../core/socket";

export type ServerDeps = {
  db: BWADb;
  runtime: SocketRuntime;
  token?: string; // required when bound to TCP
};

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });

const errResp = (status: number, code: string, message: string) =>
  json({ error: { code, message } }, { status });

function requireSock(deps: ServerDeps) {
  if (!deps.runtime.current) throw new Error("socket not connected");
  return deps.runtime.current;
}

export function createFetchHandler(deps: ServerDeps, opts: { requireAuth: boolean }) {
  return async (req: Request): Promise<Response> => {
    if (opts.requireAuth) {
      const header = req.headers.get("authorization");
      const got = header?.startsWith("Bearer ") ? header.slice(7) : null;
      if (!deps.token || got !== deps.token) {
        return errResp(401, "unauthorized", "missing or bad bearer token");
      }
    }

    const url = new URL(req.url);
    const { pathname } = url;
    const method = req.method;

    try {
      if (method === "GET" && pathname === "/v1/health") {
        return json({ ok: true, connected: !!deps.runtime.current });
      }

      if (method === "POST" && pathname === "/v1/messages") {
        const body = (await req.json()) as {
          chat: string;
          text?: string;
          media?: {
            kind: MediaInput["kind"];
            path: string;
            caption?: string;
            mimetype?: string;
            fileName?: string;
          };
        };
        const jid = resolveJid(deps.db, body.chat);
        const sock = requireSock(deps);
        if (body.text) {
          const id = await sendText(sock, jid, body.text);
          return json({ id, chat: jid });
        }
        if (body.media) {
          const id = await sendMedia(sock, jid, body.media as MediaInput);
          return json({ id, chat: jid });
        }
        return errResp(400, "bad_request", "must include text or media");
      }

      if (method === "GET" && pathname === "/v1/messages") {
        const chat = url.searchParams.get("chat");
        if (!chat) return errResp(400, "bad_request", "chat required");
        const since = url.searchParams.get("since");
        const limit = url.searchParams.get("limit");
        return json({
          messages: listMessages(deps.db, {
            chatJid: normalizeJid(chat),
            since: since ? Number(since) : undefined,
            limit: limit ? Number(limit) : undefined,
          }),
        });
      }

      if (method === "GET" && pathname === "/v1/chats") {
        return json({
          chats: listChats(deps.db, {
            limit: numOrUndef(url.searchParams.get("limit")),
            group: url.searchParams.get("group") === "1",
            dm: url.searchParams.get("dm") === "1",
            search: url.searchParams.get("search") ?? undefined,
          }),
        });
      }

      if (method === "GET" && pathname === "/v1/contacts") {
        return json({ contacts: listContacts(deps.db) });
      }

      if (method === "GET" && pathname === "/v1/groups") {
        return json({ groups: listGroups(deps.db) });
      }

      if (method === "GET" && pathname === "/v1/search") {
        const q = url.searchParams.get("q");
        if (!q) return errResp(400, "bad_request", "q required");
        const chat = url.searchParams.get("chat");
        const since = url.searchParams.get("since");
        return json({
          messages: searchMessages(deps.db, {
            query: q,
            chatJid: chat ? normalizeJid(chat) : undefined,
            since: since ? Number(since) : undefined,
            limit: numOrUndef(url.searchParams.get("limit")),
          }),
        });
      }

      if (method === "POST" && pathname === "/v1/queue") {
        const body = (await req.json()) as {
          chat: string;
          payload: QueuePayload;
          scheduled_at?: number | string | null;
          idempotency_key?: string;
        };
        const scheduledAt =
          body.scheduled_at == null
            ? null
            : typeof body.scheduled_at === "string"
              ? Date.parse(body.scheduled_at)
              : body.scheduled_at;
        const r = enqueue(deps.db, {
          chatJid: resolveJid(deps.db, body.chat),
          payload: body.payload,
          scheduledAt,
          idempotencyKey: body.idempotency_key ?? null,
        });
        return json(r);
      }

      if (method === "GET" && pathname === "/v1/queue") {
        const status = url.searchParams.get("status") as
          | "pending"
          | "sending"
          | "sent"
          | "failed"
          | "cancelled"
          | null;
        return json({ items: listQueue(deps.db, status ? { status } : undefined) });
      }

      const queueDel = pathname.match(/^\/v1\/queue\/(\d+)$/);
      if (method === "DELETE" && queueDel) {
        const ok = cancelQueueItem(deps.db, Number(queueDel[1]));
        return json({ cancelled: ok });
      }

      return errResp(404, "not_found", `no route for ${method} ${pathname}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return errResp(500, "internal_error", message);
    }
  };
}

function numOrUndef(s: string | null): number | undefined {
  return s == null ? undefined : Number(s);
}

export function serveUnix(socketPath: string, deps: ServerDeps) {
  return Bun.serve({
    unix: socketPath,
    fetch: createFetchHandler(deps, { requireAuth: false }),
  } as any);
}

export function serveTcp(port: number, deps: ServerDeps) {
  return Bun.serve({
    port,
    hostname: "127.0.0.1",
    fetch: createFetchHandler(deps, { requireAuth: true }),
  });
}
