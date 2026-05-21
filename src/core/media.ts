import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { downloadMediaMessage, type WAMessage } from "@whiskeysockets/baileys";
import { eq } from "drizzle-orm";
import type { BWADb } from "./db/client";
import { messageMedia } from "./db/schema";

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "application/pdf": "pdf",
};

export function getMessageMediaInfo(
  message: WAMessage["message"],
): { mime: string; width?: number; height?: number; kind: string } | null {
  if (!message) return null;
  const img = message.imageMessage;
  if (img)
    return {
      mime: img.mimetype ?? "image/jpeg",
      width: img.width ?? undefined,
      height: img.height ?? undefined,
      kind: "image",
    };
  const vid = message.videoMessage;
  if (vid)
    return {
      mime: vid.mimetype ?? "video/mp4",
      width: vid.width ?? undefined,
      height: vid.height ?? undefined,
      kind: "video",
    };
  const aud = message.audioMessage;
  if (aud) return { mime: aud.mimetype ?? "audio/ogg", kind: "audio" };
  const doc = message.documentMessage;
  if (doc) return { mime: doc.mimetype ?? "application/octet-stream", kind: "document" };
  const sticker = message.stickerMessage;
  if (sticker) return { mime: sticker.mimetype ?? "image/webp", kind: "sticker" };
  return null;
}

export async function downloadAndStore(db: BWADb, msg: WAMessage, mediaDir: string): Promise<void> {
  const info = getMessageMediaInfo(msg.message);
  if (!info || !msg.key.id) return;

  const buf = await downloadMediaMessage(msg, "buffer", {});
  const sha = createHash("sha256").update(buf).digest("hex");
  const ext = EXT_BY_MIME[info.mime] ?? "bin";
  const path = join(mediaDir, `${sha}.${ext}`);
  await writeFile(path, buf);

  db.insert(messageMedia)
    .values({
      msgId: msg.key.id,
      mime: info.mime,
      sha256: sha,
      path,
      width: info.width,
      height: info.height,
      bytes: buf.length,
    })
    .onConflictDoUpdate({
      target: messageMedia.msgId,
      set: {
        mime: info.mime,
        sha256: sha,
        path,
        bytes: buf.length,
        width: info.width,
        height: info.height,
      },
    })
    .run();
}

export function getMediaPath(db: BWADb, msgId: string): string | null {
  const row = db.select().from(messageMedia).where(eq(messageMedia.msgId, msgId)).get();
  return row?.path ?? null;
}
