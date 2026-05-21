import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const chats = sqliteTable("chats", {
  jid: text("jid").primaryKey(),
  name: text("name"),
  isGroup: integer("is_group", { mode: "boolean" }).notNull().default(false),
  lastMsgAt: integer("last_msg_at"),
  unread: integer("unread").notNull().default(0),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  metadataJson: text("metadata_json"),
});

export const contacts = sqliteTable("contacts", {
  jid: text("jid").primaryKey(),
  name: text("name"),
  notify: text("notify"),
  status: text("status"),
  verifiedName: text("verified_name"),
});

export const groups = sqliteTable("groups", {
  jid: text("jid").primaryKey(),
  subject: text("subject"),
  owner: text("owner"),
  createdAt: integer("created_at"),
  participantsJson: text("participants_json"),
});

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    chatJid: text("chat_jid").notNull(),
    fromJid: text("from_jid"),
    fromMe: integer("from_me", { mode: "boolean" }).notNull().default(false),
    ts: integer("ts").notNull(),
    type: text("type").notNull(),
    body: text("body"),
    quotedId: text("quoted_id"),
    status: integer("status"),
    rawJson: text("raw_json").notNull(),
  },
  (t) => ({
    byChatTs: index("messages_chat_ts").on(t.chatJid, sql`${t.ts} DESC`),
    byTs: index("messages_ts").on(t.ts),
  }),
);

export const messageMedia = sqliteTable("message_media", {
  msgId: text("msg_id")
    .primaryKey()
    .references(() => messages.id, {
      onDelete: "cascade",
    }),
  mime: text("mime"),
  sha256: text("sha256"),
  path: text("path"),
  width: integer("width"),
  height: integer("height"),
  bytes: integer("bytes"),
});

export const outboundQueue = sqliteTable(
  "outbound_queue",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    chatJid: text("chat_jid").notNull(),
    payloadJson: text("payload_json").notNull(),
    scheduledAt: integer("scheduled_at"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    status: text("status", {
      enum: ["pending", "sending", "sent", "failed", "cancelled"],
    })
      .notNull()
      .default("pending"),
    idempotencyKey: text("idempotency_key"),
    sentMsgId: text("sent_msg_id"),
    createdAt: integer("created_at").notNull().default(sql`(unixepoch() * 1000)`),
  },
  (t) => ({
    byStatusSched: index("queue_status_sched").on(t.status, t.scheduledAt),
    byIdem: uniqueIndex("queue_idem").on(t.idempotencyKey),
  }),
);

export const authCreds = sqliteTable("auth_creds", {
  id: integer("id").primaryKey().default(1),
  credsJson: text("creds_json").notNull(),
});

export const authKeys = sqliteTable(
  "auth_keys",
  {
    type: text("type").notNull(),
    id: text("id").notNull(),
    valueJson: text("value_json"),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.type, t.id] }),
  }),
);

export const kv = sqliteTable("kv", {
  key: text("key").primaryKey(),
  valueJson: text("value_json"),
});

export type DBSchema = {
  chats: typeof chats;
  contacts: typeof contacts;
  groups: typeof groups;
  messages: typeof messages;
  messageMedia: typeof messageMedia;
  outboundQueue: typeof outboundQueue;
  authCreds: typeof authCreds;
  authKeys: typeof authKeys;
  kv: typeof kv;
};
