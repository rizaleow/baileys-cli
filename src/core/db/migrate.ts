import type { BWADb } from "./client";
import { EMBEDDED_MIGRATIONS } from "./migrations.generated";

// Tiny in-binary migrator — does not need access to the db/migrations folder
// on disk, so it works inside `bun build --compile` binaries.
//
// Tracks applied migrations in `__bwa_migrations(tag PK, applied_at)`.
export function runMigrations(db: BWADb): void {
  db.$client.exec(
    `CREATE TABLE IF NOT EXISTS __bwa_migrations (
      tag TEXT PRIMARY KEY,
      applied_at INTEGER NOT NULL
    )`,
  );
  const seen = db.$client.prepare("SELECT tag FROM __bwa_migrations").all() as { tag: string }[];
  const applied = new Set(seen.map((r) => r.tag));

  for (const m of EMBEDDED_MIGRATIONS) {
    if (applied.has(m.tag)) continue;
    const stmts = m.sql
      .split(/--> statement-breakpoint/)
      .map((s) => s.trim())
      .filter(Boolean);
    db.$client.transaction(() => {
      for (const stmt of stmts) db.$client.exec(stmt);
      db.$client
        .prepare("INSERT INTO __bwa_migrations (tag, applied_at) VALUES (?, ?)")
        .run(m.tag, Date.now());
    })();
  }
}
