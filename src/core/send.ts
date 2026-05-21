import { readFile } from "node:fs/promises";
import type { AnyMessageContent, WASocket } from "@whiskeysockets/baileys";
import { eq, like } from "drizzle-orm";
import type { BWADb } from "./db/client";
import { contacts } from "./db/schema";

export function normalizeJid(input: string): string {
  if (input.includes("@")) return input;
  const digits = input.replace(/[^\d]/g, "");
  if (!digits) throw new Error(`cannot resolve jid: ${input}`);
  return `${digits}@s.whatsapp.net`;
}

export function resolveJid(db: BWADb, input: string): string {
  if (input.includes("@")) return input;
  if (input.startsWith("@")) {
    const q = `%${input.slice(1)}%`;
    const row =
      db.select().from(contacts).where(like(contacts.name, q)).get() ??
      db.select().from(contacts).where(like(contacts.notify, q)).get();
    if (!row) throw new Error(`contact not found: ${input}`);
    return row.jid;
  }
  return normalizeJid(input);
}

export async function sendText(sock: WASocket, jid: string, text: string): Promise<string> {
  const sent = await sock.sendMessage(jid, { text });
  return sent?.key.id ?? "";
}

export type MediaInput =
  | { kind: "image"; path: string; caption?: string }
  | { kind: "video"; path: string; caption?: string }
  | { kind: "audio"; path: string }
  | { kind: "document"; path: string; mimetype?: string; fileName?: string };

export async function sendMedia(sock: WASocket, jid: string, media: MediaInput): Promise<string> {
  const buffer = await readFile(media.path);
  let content: AnyMessageContent;
  switch (media.kind) {
    case "image":
      content = { image: buffer, caption: media.caption };
      break;
    case "video":
      content = { video: buffer, caption: media.caption };
      break;
    case "audio":
      content = { audio: buffer, mimetype: "audio/mp4" };
      break;
    case "document":
      content = {
        document: buffer,
        mimetype: media.mimetype ?? "application/octet-stream",
        fileName: media.fileName,
      };
      break;
  }
  const sent = await sock.sendMessage(jid, content);
  return sent?.key.id ?? "";
}

// re-export contacts table eq to dodge unused warning
void eq;
