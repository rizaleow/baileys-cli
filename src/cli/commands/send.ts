import { resolve } from "node:path";
import { api, type ClientOpts } from "../httpClient";

export async function sendText(opts: ClientOpts, chat: string, text: string) {
  const r = await api.sendText(opts, chat, text);
  console.log(`sent ${r.id} -> ${r.chat}`);
}

export async function sendMedia(
  opts: ClientOpts,
  chat: string,
  path: string,
  flags: { caption?: string; kind?: "image" | "video" | "audio" | "document" },
) {
  const kind = flags.kind ?? guessKind(path);
  const absPath = resolve(path);
  const r = await api.sendMedia(opts, chat, {
    kind,
    path: absPath,
    caption: flags.caption,
  });
  console.log(`sent ${r.id} -> ${r.chat}`);
}

function guessKind(path: string): "image" | "video" | "audio" | "document" {
  const ext = path.toLowerCase().split(".").pop() ?? "";
  if (["jpg", "jpeg", "png", "gif", "webp"].includes(ext)) return "image";
  if (["mp4", "mov", "mkv", "webm"].includes(ext)) return "video";
  if (["mp3", "m4a", "ogg", "opus", "wav"].includes(ext)) return "audio";
  return "document";
}
