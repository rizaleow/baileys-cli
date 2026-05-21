import { api, type ClientOpts } from "../httpClient";

export async function search(
  opts: ClientOpts,
  query: string,
  flags: { chat?: string; since?: string },
) {
  const since = flags.since ? Date.parse(flags.since) : undefined;
  const { messages } = await api.search(opts, query, { chat: flags.chat, since });
  for (const m of messages as Array<{ ts: number; chatJid: string; body: string | null }>) {
    console.log(`${new Date(m.ts).toISOString()}\t${m.chatJid}\t${m.body ?? ""}`);
  }
}

export async function contactsList(opts: ClientOpts) {
  const { contacts } = await api.listContacts(opts);
  for (const c of contacts as Array<{ jid: string; name: string | null; notify: string | null }>) {
    console.log(`${c.jid}\t${c.name ?? c.notify ?? ""}`);
  }
}

export async function groupsList(opts: ClientOpts) {
  const { groups } = await api.listGroups(opts);
  for (const g of groups as Array<{ jid: string; subject: string | null }>) {
    console.log(`${g.jid}\t${g.subject ?? ""}`);
  }
}
