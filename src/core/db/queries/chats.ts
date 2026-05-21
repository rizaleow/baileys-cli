import { and, desc, eq, like, type SQL, sql } from "drizzle-orm";
import type { BWADb } from "../client";
import { chats } from "../schema";

export function listChats(
  db: BWADb,
  opts?: { limit?: number; group?: boolean; dm?: boolean; search?: string },
) {
  const conds: SQL[] = [];
  if (opts?.group) conds.push(eq(chats.isGroup, true));
  if (opts?.dm) conds.push(eq(chats.isGroup, false));
  if (opts?.search) conds.push(like(chats.name, `%${opts.search}%`));
  const q = db.select().from(chats);
  const filtered = conds.length ? q.where(and(...conds)) : q;
  return filtered
    .orderBy(desc(chats.lastMsgAt))
    .limit(opts?.limit ?? 100)
    .all();
}

void sql;
