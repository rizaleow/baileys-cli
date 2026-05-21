import { api, type ClientOpts } from "../httpClient";

export async function messagesList(
  opts: ClientOpts,
  jid: string,
  flags: { since?: string; limit?: number },
) {
  const since = flags.since ? Date.parse(flags.since) : undefined;
  const { messages } = await api.listMessages(opts, jid, { since, limit: flags.limit });
  for (const m of messages as Array<{
    id: string;
    chatJid: string;
    fromJid: string | null;
    fromMe: boolean;
    ts: number;
    type: string;
    body: string | null;
  }>) {
    const who = m.fromMe ? "me" : (m.fromJid ?? "?");
    const t = new Date(m.ts).toISOString();
    console.log(`${t}\t${who}\t${m.type}\t${m.body ?? ""}`);
  }
}
