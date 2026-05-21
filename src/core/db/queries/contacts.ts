import { asc } from "drizzle-orm";
import type { BWADb } from "../client";
import { contacts } from "../schema";

export function listContacts(db: BWADb) {
  return db.select().from(contacts).orderBy(asc(contacts.name)).all();
}
