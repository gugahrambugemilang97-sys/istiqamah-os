import { readFileSync } from "node:fs";
import path from "node:path";
import type { Db } from "./db";

let done: Promise<void> | null = null;

export function migrationSql(): string {
  return readFileSync(path.join(process.cwd(), "db/migrations/001_cloud.sql"), "utf8");
}

/**
 * Menjalankan migrasi (idempoten) sekali per instance server, dikunci dengan
 * advisory lock agar instance paralel tidak bertabrakan.
 */
export function ensureSchema(db: Db): Promise<void> {
  if (!done) {
    done = db
      .asSystem(async (q) => {
        await q.query("SELECT pg_advisory_xact_lock(727001)");
        await q.query(migrationSql());
      })
      .catch((e) => {
        done = null;
        throw e;
      });
  }
  return done;
}

export function resetSchemaFlag() {
  done = null;
}
