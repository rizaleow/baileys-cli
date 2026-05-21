import type { BWADb } from "./db/client";

export type QueuePayload =
  | { kind: "text"; text: string }
  | {
      kind: "media";
      mediaKind: "image" | "video" | "audio" | "document";
      path: string;
      caption?: string;
      mimetype?: string;
      fileName?: string;
    };

export type SendFn = (chatJid: string, payload: QueuePayload) => Promise<string>; // returns sent message id

// Backoff between attempts in ms.
const RETRY_DELAYS_MS = [
  60_000,
  5 * 60_000,
  30 * 60_000,
  2 * 60 * 60_000,
  6 * 60 * 60_000,
  24 * 60 * 60_000,
];
const MAX_ATTEMPTS = 6;
const CLAIM_BATCH = 16;

export type SchedulerOptions = {
  db: BWADb;
  send: SendFn;
  tickMs?: number;
  now?: () => number; // injectable for tests
};

export type Scheduler = {
  start: () => void;
  stop: () => void;
  tick: () => Promise<void>; // exposed for tests
};

export function createScheduler(opts: SchedulerOptions): Scheduler {
  const tickMs = opts.tickMs ?? 1000;
  const now = opts.now ?? Date.now;
  let timer: ReturnType<typeof setInterval> | null = null;
  let inFlight = false;

  const claim = (): Array<{
    id: number;
    chatJid: string;
    payloadJson: string;
    attempts: number;
  }> => {
    const stmt = opts.db.$client.prepare(`
      UPDATE outbound_queue
        SET status = 'sending', attempts = attempts + 1
      WHERE id IN (
        SELECT id FROM outbound_queue
        WHERE status = 'pending'
          AND (scheduled_at IS NULL OR scheduled_at <= ?)
        ORDER BY scheduled_at, id
        LIMIT ?
      )
      RETURNING id, chat_jid as chatJid, payload_json as payloadJson, attempts
    `);
    return stmt.all(now(), CLAIM_BATCH) as Array<{
      id: number;
      chatJid: string;
      payloadJson: string;
      attempts: number;
    }>;
  };

  const markSent = opts.db.$client.prepare(
    `UPDATE outbound_queue SET status='sent', sent_msg_id=?, last_error=NULL WHERE id=?`,
  );
  const markRetry = opts.db.$client.prepare(
    `UPDATE outbound_queue SET status='pending', scheduled_at=?, last_error=? WHERE id=?`,
  );
  const markFailed = opts.db.$client.prepare(
    `UPDATE outbound_queue SET status='failed', last_error=? WHERE id=?`,
  );

  const tick = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      const rows = claim();
      for (const row of rows) {
        try {
          const payload = JSON.parse(row.payloadJson) as QueuePayload;
          const sentId = await opts.send(row.chatJid, payload);
          markSent.run(sentId, row.id);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (row.attempts >= MAX_ATTEMPTS) {
            markFailed.run(msg, row.id);
          } else {
            const delay = RETRY_DELAYS_MS[Math.min(row.attempts - 1, RETRY_DELAYS_MS.length - 1)]!;
            markRetry.run(now() + delay, msg, row.id);
          }
        }
      }
    } finally {
      inFlight = false;
    }
  };

  return {
    start: () => {
      if (timer) return;
      timer = setInterval(() => {
        void tick();
      }, tickMs);
    },
    stop: () => {
      if (timer) clearInterval(timer);
      timer = null;
    },
    tick,
  };
}
