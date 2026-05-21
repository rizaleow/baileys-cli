import {
  type AuthenticationCreds,
  type AuthenticationState,
  BufferJSON,
  initAuthCreds,
  proto,
  type SignalDataTypeMap,
  type SignalKeyStore,
} from "@whiskeysockets/baileys";
import { and, eq, inArray } from "drizzle-orm";
import type { BWADb } from "./db/client";
import { authCreds, authKeys } from "./db/schema";

const CREDS_ROW_ID = 1;

export async function useDrizzleAuthState(db: BWADb): Promise<{
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
}> {
  const existing = db.select().from(authCreds).where(eq(authCreds.id, CREDS_ROW_ID)).get();

  const creds: AuthenticationCreds = existing
    ? JSON.parse(existing.credsJson, BufferJSON.reviver)
    : initAuthCreds();

  const saveCreds = async () => {
    const json = JSON.stringify(creds, BufferJSON.replacer);
    db.insert(authCreds)
      .values({ id: CREDS_ROW_ID, credsJson: json })
      .onConflictDoUpdate({ target: authCreds.id, set: { credsJson: json } })
      .run();
  };

  if (!existing) await saveCreds();

  const keys: SignalKeyStore = {
    get: async (type, ids) => {
      const rows = db
        .select()
        .from(authKeys)
        .where(and(eq(authKeys.type, type as string), inArray(authKeys.id, ids)))
        .all();
      const out: Record<string, SignalDataTypeMap[typeof type]> = {};
      for (const row of rows) {
        if (row.valueJson == null) continue;
        let value = JSON.parse(row.valueJson, BufferJSON.reviver);
        if (type === "app-state-sync-key" && value) {
          value = proto.Message.AppStateSyncKeyData.fromObject(value);
        }
        out[row.id] = value;
      }
      return out;
    },
    set: async (data) => {
      db.transaction((tx) => {
        for (const type of Object.keys(data) as (keyof SignalDataTypeMap)[]) {
          const bucket = data[type];
          if (!bucket) continue;
          for (const id of Object.keys(bucket)) {
            const value = bucket[id];
            if (value == null) {
              tx.delete(authKeys)
                .where(and(eq(authKeys.type, type as string), eq(authKeys.id, id)))
                .run();
            } else {
              const json = JSON.stringify(value, BufferJSON.replacer);
              tx.insert(authKeys)
                .values({ type: type as string, id, valueJson: json })
                .onConflictDoUpdate({
                  target: [authKeys.type, authKeys.id],
                  set: { valueJson: json },
                })
                .run();
            }
          }
        }
      });
    },
    clear: async () => {
      db.delete(authKeys).run();
    },
  };

  return { state: { creds, keys }, saveCreds };
}

export function clearAuth(db: BWADb): void {
  db.delete(authKeys).run();
  db.delete(authCreds).run();
}
