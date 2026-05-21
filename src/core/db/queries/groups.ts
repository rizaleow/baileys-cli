import { asc } from "drizzle-orm";
import type { BWADb } from "../client";
import { groups } from "../schema";

export function listGroups(db: BWADb) {
  return db.select().from(groups).orderBy(asc(groups.subject)).all();
}
