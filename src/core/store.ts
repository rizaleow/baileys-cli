import {
  type BaileysEventMap,
  BufferJSON,
  type proto,
  type WAMessage,
} from "@whiskeysockets/baileys";
import { eq, sql } from "drizzle-orm";
import type { BWADb } from "./db/client";
import { chats, contacts, groups, messages } from "./db/schema";

function extractBody(m: WAMessage["message"]): string | null {
  if (!m) return null;
  return (
    m.conversation ??
    m.extendedTextMessage?.text ??
    m.imageMessage?.caption ??
    m.videoMessage?.caption ??
    m.documentMessage?.caption ??
    null
  );
}

function extractType(m: WAMessage["message"]): string {
  if (!m) return "unknown";
  const keys = Object.keys(m).filter((k) => k !== "messageContextInfo" && (m as any)[k] != null);
  return keys[0] ?? "unknown";
}

function extractQuotedId(m: WAMessage["message"]): string | null {
  return m?.extendedTextMessage?.contextInfo?.stanzaId ?? null;
}

export function persistMessage(db: BWADb, msg: WAMessage): void {
  if (!msg.key.id || !msg.key.remoteJid) return;
  const chatJid = msg.key.remoteJid;
  const fromMe = !!msg.key.fromMe;
  const fromJid = fromMe ? null : (msg.key.participant ?? msg.key.remoteJid);
  const tsRaw = msg.messageTimestamp;
  const ts = typeof tsRaw === "number" ? tsRaw * 1000 : Number(tsRaw ?? 0) * 1000;
  const body = extractBody(msg.message);
  const type = extractType(msg.message);
  const quotedId = extractQuotedId(msg.message);
  const rawJson = JSON.stringify(msg, BufferJSON.replacer);

  db.insert(messages)
    .values({
      id: msg.key.id,
      chatJid,
      fromJid,
      fromMe,
      ts,
      type,
      body,
      quotedId,
      status: typeof msg.status === "number" ? msg.status : null,
      rawJson,
    })
    .onConflictDoUpdate({
      target: messages.id,
      set: { body, type, status: typeof msg.status === "number" ? msg.status : null, rawJson },
    })
    .run();

  db.insert(chats)
    .values({
      jid: chatJid,
      isGroup: chatJid.endsWith("@g.us"),
      lastMsgAt: ts,
    })
    .onConflictDoUpdate({
      target: chats.jid,
      set: { lastMsgAt: ts, isGroup: chatJid.endsWith("@g.us") },
    })
    .run();
}

export function getMessageProto(db: BWADb, id: string): proto.IMessage | undefined {
  const row = db.select().from(messages).where(eq(messages.id, id)).get();
  if (!row) return undefined;
  const wa = JSON.parse(row.rawJson, BufferJSON.reviver) as WAMessage;
  return wa.message ?? undefined;
}

export function ingestEvents(db: BWADb, events: Partial<BaileysEventMap>): void {
  db.transaction(() => {
    const upsert = events["messages.upsert"];
    if (upsert) {
      for (const m of upsert.messages) persistMessage(db, m);
    }

    const updates = events["messages.update"];
    if (updates) {
      for (const u of updates) {
        if (!u.key.id) continue;
        if (typeof u.update.status === "number") {
          db.update(messages)
            .set({ status: u.update.status })
            .where(eq(messages.id, u.key.id))
            .run();
        }
      }
    }

    const hist = events["messaging-history.set"];
    if (hist) {
      for (const m of hist.messages) persistMessage(db, m);
      for (const c of hist.chats) {
        if (!c.id) continue;
        db.insert(chats)
          .values({
            jid: c.id,
            name: c.name ?? null,
            isGroup: c.id.endsWith("@g.us"),
            lastMsgAt: c.conversationTimestamp ? Number(c.conversationTimestamp) * 1000 : null,
            unread: c.unreadCount ?? 0,
            archived: !!c.archived,
          })
          .onConflictDoUpdate({
            target: chats.jid,
            set: { name: c.name ?? null, unread: c.unreadCount ?? 0, archived: !!c.archived },
          })
          .run();
      }
      for (const c of hist.contacts) {
        if (!c.id) continue;
        db.insert(contacts)
          .values({
            jid: c.id,
            name: c.name ?? null,
            notify: c.notify ?? null,
            status: c.status ?? null,
            verifiedName: c.verifiedName ?? null,
          })
          .onConflictDoUpdate({
            target: contacts.jid,
            set: { name: c.name ?? null, notify: c.notify ?? null },
          })
          .run();
      }
    }

    const cu = events["chats.upsert"];
    if (cu) {
      for (const c of cu) {
        if (!c.id) continue;
        db.insert(chats)
          .values({
            jid: c.id,
            name: c.name ?? null,
            isGroup: c.id.endsWith("@g.us"),
          })
          .onConflictDoUpdate({
            target: chats.jid,
            set: { name: c.name ?? null },
          })
          .run();
      }
    }

    const cup = events["chats.update"];
    if (cup) {
      for (const c of cup) {
        if (!c.id) continue;
        const set: Record<string, unknown> = {};
        if (c.name !== undefined) set.name = c.name;
        if (c.unreadCount !== undefined) set.unread = c.unreadCount;
        if (c.archived !== undefined) set.archived = !!c.archived;
        if (Object.keys(set).length === 0) continue;
        db.update(chats).set(set).where(eq(chats.jid, c.id)).run();
      }
    }

    const contactsUp = events["contacts.upsert"];
    if (contactsUp) {
      for (const c of contactsUp) {
        if (!c.id) continue;
        db.insert(contacts)
          .values({
            jid: c.id,
            name: c.name ?? null,
            notify: c.notify ?? null,
          })
          .onConflictDoUpdate({
            target: contacts.jid,
            set: { name: c.name ?? null, notify: c.notify ?? null },
          })
          .run();
      }
    }

    const groupsUp = events["groups.upsert"];
    if (groupsUp) {
      for (const g of groupsUp) {
        db.insert(groups)
          .values({
            jid: g.id,
            subject: g.subject ?? null,
            owner: g.owner ?? null,
            createdAt: g.creation ? Number(g.creation) * 1000 : null,
            participantsJson: JSON.stringify(g.participants ?? []),
          })
          .onConflictDoUpdate({
            target: groups.jid,
            set: {
              subject: g.subject ?? null,
              participantsJson: JSON.stringify(g.participants ?? []),
            },
          })
          .run();
        db.insert(chats)
          .values({ jid: g.id, name: g.subject ?? null, isGroup: true })
          .onConflictDoUpdate({
            target: chats.jid,
            set: { name: g.subject ?? null, isGroup: true },
          })
          .run();
      }
    }
  });
}

// silence unused-import warning for sql tagged template helper kept for future
void sql;
