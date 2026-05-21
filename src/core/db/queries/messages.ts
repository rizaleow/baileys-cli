import { and, desc, eq, gte, like, or } from "drizzle-orm";
import type { BWADb } from "../client";
import { messages } from "../schema";

export function listMessages(db: BWADb, opts: { chatJid: string; since?: number; limit?: number }) {
  const where = opts.since
    ? and(eq(messages.chatJid, opts.chatJid), gte(messages.ts, opts.since))
    : eq(messages.chatJid, opts.chatJid);
  return db
    .select()
    .from(messages)
    .where(where)
    .orderBy(desc(messages.ts))
    .limit(opts.limit ?? 50)
    .all();
}

export function searchMessages(
  db: BWADb,
  opts: { query: string; chatJid?: string; since?: number; limit?: number },
) {
  const conds = [like(messages.body, `%${opts.query}%`)];
  if (opts.chatJid) conds.push(eq(messages.chatJid, opts.chatJid));
  if (opts.since) conds.push(gte(messages.ts, opts.since));
  return db
    .select()
    .from(messages)
    .where(and(...conds))
    .orderBy(desc(messages.ts))
    .limit(opts.limit ?? 50)
    .all();
}

// silence unused-import
void or;
