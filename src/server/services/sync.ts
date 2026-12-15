import type { Db } from "../db";
import { bad } from "../errors";

/** Tabel lokal yang boleh disinkronkan (daftar tetap, mencegah penyalahgunaan penyimpanan). */
export const SYNCABLE = new Set([
  "user_fikih_settings",
  "family_profiles",
  "udzur_cycles",
  "safar_sessions",
  "habit_definitions",
  "ibadah_logs",
  "puasa_qadha_ledger",
  "quran_khatam_plans",
  "tahfidz_srs_cards",
  "tadabbur_journals",
  "prayer_anchored_tasks",
  "zakat_portfolios",
]);

export interface EnvelopeChange {
  idempotency_key: string;
  table: string;
  record_id: string;
  op: "UPSERT" | "DELETE";
  sync_version: number;
  ciphertext: string;
  iv: string;
}

export const MAX_PUSH = 50;
const MAX_CIPHERTEXT = 64 * 1024;

export function validateChanges(raw: unknown): EnvelopeChange[] {
  const arr = (raw as { changes?: unknown })?.changes;
  if (!Array.isArray(arr) || arr.length === 0 || arr.length > MAX_PUSH) throw bad(`changes wajib array 1–${MAX_PUSH}`);
  return arr.map((c: Record<string, unknown>) => {
    const ch = {
      idempotency_key: String(c.idempotency_key ?? ""),
      table: String(c.table ?? ""),
      record_id: String(c.record_id ?? ""),
      op: c.op === "DELETE" ? "DELETE" : "UPSERT",
      sync_version: Number(c.sync_version),
      ciphertext: String(c.ciphertext ?? ""),
      iv: String(c.iv ?? ""),
    } as EnvelopeChange;
    if (!ch.idempotency_key || ch.idempotency_key.length > 200) throw bad("idempotency_key tidak valid");
    if (!SYNCABLE.has(ch.table)) throw bad(`Tabel tidak dikenal: ${ch.table}`);
    if (!ch.record_id || ch.record_id.length > 64) throw bad("record_id tidak valid");
    if (!Number.isSafeInteger(ch.sync_version) || ch.sync_version < 1) throw bad("sync_version tidak valid");
    if (!ch.ciphertext || ch.ciphertext.length > MAX_CIPHERTEXT || !ch.iv || ch.iv.length > 64) throw bad("Amplop terenkripsi tidak valid");
    return ch;
  });
}

/**
 * Push delta: idempoten per `idempotency_key`; versi yang lebih lama atau sama
 * dari versi server ditolak sebagai konflik (server menang, klien akan pull).
 * Semua perubahan tetap di-ack agar antrean klien tidak macet.
 */
export async function push(db: Db, userId: string, changes: EnvelopeChange[]) {
  return db.asUser(userId, async (q) => {
    const acked: string[] = [];
    const conflicts: { idempotency_key: string; table: string; record_id: string; server_version: number }[] = [];
    for (const c of changes) {
      const dup = await q.query("SELECT 1 FROM sync_receipts WHERE idempotency_key = $1", [c.idempotency_key]);
      if (dup.rows.length) {
        acked.push(c.idempotency_key);
        continue;
      }
      const cur = await q.query<{ version: string }>(
        "SELECT version FROM sync_records WHERE table_name = $1 AND record_id = $2 FOR UPDATE",
        [c.table, c.record_id],
      );
      const serverVersion = cur.rows[0] ? Number(cur.rows[0].version) : 0;
      if (serverVersion >= c.sync_version) {
        conflicts.push({ idempotency_key: c.idempotency_key, table: c.table, record_id: c.record_id, server_version: serverVersion });
      } else {
        await q.query(
          `INSERT INTO sync_records (user_id, table_name, record_id, version, ciphertext, iv, deleted)
           VALUES (current_app_user(), $1, $2, $3, $4, $5, $6)
           ON CONFLICT (user_id, table_name, record_id) DO UPDATE
           SET version = EXCLUDED.version, ciphertext = EXCLUDED.ciphertext, iv = EXCLUDED.iv,
               deleted = EXCLUDED.deleted, server_seq = nextval('sync_seq'), updated_at = NOW()`,
          [c.table, c.record_id, c.sync_version, c.ciphertext, c.iv, c.op === "DELETE"],
        );
      }
      await q.query("INSERT INTO sync_receipts (user_id, idempotency_key) VALUES (current_app_user(), $1)", [c.idempotency_key]);
      acked.push(c.idempotency_key);
    }
    return { acked, conflicts, persisted: true };
  });
}

export const PULL_LIMIT = 500;

export async function pull(db: Db, userId: string, since: number) {
  if (!Number.isSafeInteger(since) || since < 0) throw bad("since tidak valid");
  const { rows } = await db.asUser(userId, (q) =>
    q.query<{ table_name: string; record_id: string; version: string; ciphertext: string; iv: string; deleted: boolean; server_seq: string }>(
      `SELECT table_name, record_id, version, ciphertext, iv, deleted, server_seq
       FROM sync_records WHERE server_seq > $1 ORDER BY server_seq LIMIT ${PULL_LIMIT}`,
      [since],
    ),
  );
  const changes = rows.map((r) => ({
    table: r.table_name,
    record_id: r.record_id,
    version: Number(r.version),
    ciphertext: r.ciphertext,
    iv: r.iv,
    deleted: r.deleted,
    seq: Number(r.server_seq),
  }));
  return { changes, cursor: changes.length ? changes[changes.length - 1].seq : since, has_more: changes.length === PULL_LIMIT };
}
