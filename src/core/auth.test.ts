import { expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearAuth, useDrizzleAuthState } from "./auth";
import { openDb } from "./db/client";
import { runMigrations } from "./db/migrate";

function freshDb() {
  const path = join(tmpdir(), `bwa-auth-${Date.now()}-${Math.random()}.db`);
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

test("useDrizzleAuthState initializes creds when DB is empty", async () => {
  const { db, cleanup } = freshDb();
  try {
    const { state, saveCreds } = await useDrizzleAuthState(db);
    expect(state.creds).toBeDefined();
    expect(state.creds.noiseKey).toBeDefined();
    await saveCreds();
  } finally {
    cleanup();
  }
});

test("creds round-trip via BufferJSON preserves Buffer fields", async () => {
  const { db, cleanup } = freshDb();
  try {
    const a = await useDrizzleAuthState(db);
    const originalPrivate = a.state.creds.noiseKey.private;
    await a.saveCreds();

    const b = await useDrizzleAuthState(db);
    expect(Buffer.isBuffer(b.state.creds.noiseKey.private)).toBe(true);
    expect(Buffer.compare(b.state.creds.noiseKey.private, originalPrivate)).toBe(0);
  } finally {
    cleanup();
  }
});

test("keys set/get/clear round-trip", async () => {
  const { db, cleanup } = freshDb();
  try {
    const { state } = await useDrizzleAuthState(db);
    await state.keys.set({
      "pre-key": {
        "1": {
          keyPair: {
            public: Buffer.from([1, 2, 3]),
            private: Buffer.from([4, 5, 6]),
          },
        } as any,
      },
    });

    const got = await state.keys.get("pre-key", ["1", "missing"]);
    expect(Object.keys(got)).toEqual(["1"]);
    expect(Buffer.compare((got["1"] as any).keyPair.public, Buffer.from([1, 2, 3]))).toBe(0);

    await state.keys.set({ "pre-key": { "1": null } });
    const after = await state.keys.get("pre-key", ["1"]);
    expect(Object.keys(after)).toEqual([]);

    await state.keys.set({ "pre-key": { "2": { x: 1 } as any } });
    await state.keys.clear?.();
    const cleared = await state.keys.get("pre-key", ["2"]);
    expect(Object.keys(cleared)).toEqual([]);
  } finally {
    cleanup();
  }
});

test("clearAuth wipes both tables", async () => {
  const { db, cleanup } = freshDb();
  try {
    const { state, saveCreds } = await useDrizzleAuthState(db);
    await saveCreds();
    await state.keys.set({ "pre-key": { "1": { x: 1 } as any } });
    clearAuth(db);
    const fresh = await useDrizzleAuthState(db);
    const got = await fresh.state.keys.get("pre-key", ["1"]);
    expect(Object.keys(got)).toEqual([]);
  } finally {
    cleanup();
  }
});
