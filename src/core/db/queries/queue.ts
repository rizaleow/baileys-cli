import { asc, eq, sql } from "drizzle-orm";
import type { QueuePayload } from "../../scheduler";
import type { BWADb } from "../client";
import { outboundQueue } from "../schema";

export type EnqueueArgs = {
  chatJid: string;
  payload: QueuePayload;
  scheduledAt?: number | null;
  idempotencyKey?: string | null;
};

export function enqueue(db: BWADb, args: EnqueueArgs): { id: number; deduped: boolean } {
  if (args.idempotencyKey) {
    const existing = db
      .select()
      .from(outboundQueue)
      .where(eq(outboundQueue.idempotencyKey, args.idempotencyKey))
      .get();
    if (existing) return { id: existing.id, deduped: true };
  }
  const inserted = db
    .insert(outboundQueue)
    .values({
      chatJid: args.chatJid,
      payloadJson: JSON.stringify(args.payload),
      scheduledAt: args.scheduledAt ?? null,
      idempotencyKey: args.idempotencyKey ?? null,
    })
    .returning({ id: outboundQueue.id })
    .get();
  return { id: inserted!.id, deduped: false };
}

export function listQueue(
  db: BWADb,
  filter?: { status?: "pending" | "sending" | "sent" | "failed" | "cancelled" },
) {
  if (filter?.status) {
    return db
      .select()
      .from(outboundQueue)
      .where(eq(outboundQueue.status, filter.status))
      .orderBy(asc(outboundQueue.scheduledAt), asc(outboundQueue.id))
      .all();
  }
  return db
    .select()
    .from(outboundQueue)
    .orderBy(asc(outboundQueue.scheduledAt), asc(outboundQueue.id))
    .all();
}

export function cancelQueueItem(db: BWADb, id: number): boolean {
  const result = db.$client
    .prepare(`UPDATE outbound_queue SET status='cancelled' WHERE id=? AND status='pending'`)
    .run(id);
  return (result.changes ?? 0) > 0;
}

// dodge unused-import warnings
void sql;
