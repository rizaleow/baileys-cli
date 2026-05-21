import { api, type ClientOpts } from "../httpClient";

export async function queueAdd(
  opts: ClientOpts,
  chat: string,
  text: string,
  flags: { at?: string; idem?: string },
) {
  const scheduledAt = flags.at ? Date.parse(flags.at) : null;
  const r = await api.queueAdd(opts, {
    chat,
    payload: { kind: "text", text },
    scheduled_at: scheduledAt,
    idempotency_key: flags.idem,
  });
  console.log(`queued #${r.id}${r.deduped ? " (deduped)" : ""}`);
}

export async function queueList(opts: ClientOpts, flags: { status?: string }) {
  const { items } = await api.queueList(opts, flags.status);
  for (const i of items as Array<{
    id: number;
    chatJid: string;
    payloadJson: string;
    status: string;
    attempts: number;
    scheduledAt: number | null;
    lastError: string | null;
  }>) {
    const at = i.scheduledAt ? new Date(i.scheduledAt).toISOString() : "-";
    console.log(
      `#${i.id}\t${i.status}\t${i.chatJid}\t@${at}\tattempts=${i.attempts}\t${i.lastError ?? ""}`,
    );
  }
}

export async function queueCancel(opts: ClientOpts, id: number) {
  const r = await api.queueCancel(opts, id);
  console.log(r.cancelled ? `cancelled #${id}` : `not pending: #${id}`);
}
