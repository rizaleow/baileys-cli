import { expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { enqueue, listQueue } from "./db/queries/queue";
import { createScheduler } from "./scheduler";

function freshDb() {
  const path = join(tmpdir(), `bwa-sched-${Date.now()}-${Math.random()}.db`);
  const db = openDb(path);
  runMigrations(db);
  return {
    db,
    cleanup: () => {
      db.$client.close();
      try {
        rmSync(path);
      } catch {}
    },
  };
}

test("scheduler sends pending and marks sent", async () => {
  const { db, cleanup } = freshDb();
  try {
    enqueue(db, { chatJid: "x@s.whatsapp.net", payload: { kind: "text", text: "hi" } });

    let calls = 0;
    const sched = createScheduler({
      db,
      send: async () => {
        calls++;
        return `msg_${calls}`;
      },
    });
    await sched.tick();

    const items = listQueue(db);
    expect(items.length).toBe(1);
    expect(items[0]!.status).toBe("sent");
    expect(items[0]!.sentMsgId).toBe("msg_1");
    expect(calls).toBe(1);
  } finally {
    cleanup();
  }
});

test("scheduler retries with backoff on failure, fails after max attempts", async () => {
  const { db, cleanup } = freshDb();
  try {
    enqueue(db, { chatJid: "x", payload: { kind: "text", text: "boom" } });

    let nowVal = 1_000_000;
    const sched = createScheduler({
      db,
      send: async () => {
        throw new Error("fail");
      },
      now: () => nowVal,
    });

    // 6 attempts each fail; on the 6th attempts == MAX_ATTEMPTS so it goes failed.
    for (let i = 0; i < 6; i++) {
      await sched.tick();
      const row = listQueue(db)[0]!;
      if (i < 5) {
        expect(row.status).toBe("pending");
        expect(row.attempts).toBe(i + 1);
        nowVal = (row.scheduledAt ?? 0) + 1;
      }
    }
    expect(listQueue(db)[0]!.status).toBe("failed");
    expect(listQueue(db)[0]!.attempts).toBe(6);
  } finally {
    cleanup();
  }
});

test("scheduler honors scheduled_at", async () => {
  const { db, cleanup } = freshDb();
  try {
    enqueue(db, {
      chatJid: "x",
      payload: { kind: "text", text: "later" },
      scheduledAt: 10_000,
    });

    let calls = 0;
    const sched = createScheduler({
      db,
      send: async () => {
        calls++;
        return `id_${calls}`;
      },
      now: () => 5_000,
    });
    await sched.tick();
    expect(calls).toBe(0);
    expect(listQueue(db)[0]!.status).toBe("pending");

    const sched2 = createScheduler({
      db,
      send: async () => {
        calls++;
        return `id_${calls}`;
      },
      now: () => 11_000,
    });
    await sched2.tick();
    expect(calls).toBe(1);
    expect(listQueue(db)[0]!.status).toBe("sent");
  } finally {
    cleanup();
  }
});

test("idempotencyKey dedupes enqueues", async () => {
  const { db, cleanup } = freshDb();
  try {
    const a = enqueue(db, {
      chatJid: "x",
      payload: { kind: "text", text: "1" },
      idempotencyKey: "k1",
    });
    const b = enqueue(db, {
      chatJid: "x",
      payload: { kind: "text", text: "2" },
      idempotencyKey: "k1",
    });
    expect(b.deduped).toBe(true);
    expect(b.id).toBe(a.id);
    expect(listQueue(db).length).toBe(1);
  } finally {
    cleanup();
  }
});
