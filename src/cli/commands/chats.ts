import { api, type ClientOpts } from "../httpClient";

export async function chatsList(
  opts: ClientOpts,
  flags: { limit?: number; group?: boolean; dm?: boolean; search?: string },
) {
  const { chats } = await api.listChats(opts, flags);
  for (const c of chats as Array<{
    jid: string;
    name: string | null;
    isGroup: boolean;
    lastMsgAt: number | null;
  }>) {
    const last = c.lastMsgAt ? new Date(c.lastMsgAt).toISOString() : "-";
    const tag = c.isGroup ? "[g]" : "[d]";
    console.log(`${tag} ${c.jid}\t${c.name ?? ""}\t${last}`);
  }
}
