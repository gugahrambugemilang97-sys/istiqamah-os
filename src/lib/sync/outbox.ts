import { getDb, type OutboxEntry } from "../db/schema";

export interface PushResult {
  /** idempotency_key yang sudah diterima server (termasuk duplikat yang di-ignore) */
  acked: string[];
  /** Konflik versi: server menyimpan versi lebih baru; klien harus pull */
  conflicts?: { idempotency_key: string; server_version: number }[];
}

export interface PullResult {
  changes: { table: string; record: Record<string, unknown> }[];
  server_version: number;
}

/** Transport dapat diganti (fetch ke /api/sync, mock di tes, dll). */
export interface SyncTransport {
  push(batch: OutboxEntry[]): Promise<PushResult>;
  pull?(sinceVersion: number): Promise<PullResult>;
}

export const MAX_BATCH = 50;
const BASE_BACKOFF_MS = 2_000;
const MAX_BACKOFF_MS = 5 * 60_000;

export function backoffMs(attempts: number): number {
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** Math.max(0, attempts - 1));
}

/**
 * Mengirim antrean outbox secara berurutan (FIFO per `seq`). Entri yang di-ack
 * dihapus; entri gagal dijadwalkan ulang dengan exponential backoff.
 * Aman diulang: server men-deduplikasi berdasarkan `idempotency_key`.
 */
export async function flushOutbox(transport: SyncTransport, now = Date.now()) {
  const db = getDb();
  const due = (await db.outbox.orderBy("seq").toArray()).filter((e) => e.next_attempt_at <= now);
  let pushed = 0;
  let failed = 0;
  let conflicts = 0;
  for (let i = 0; i < due.length; i += MAX_BATCH) {
    const batch = due.slice(i, i + MAX_BATCH);
    try {
      const res = await transport.push(batch);
      const acked = new Set(res.acked);
      conflicts += res.conflicts?.length ?? 0;
      await db.transaction("rw", db.outbox, async () => {
        for (const e of batch) {
          if (acked.has(e.idempotency_key)) {
            await db.outbox.delete(e.seq!);
            pushed++;
          }
        }
      });
    } catch (err) {
      failed += batch.length;
      await db.transaction("rw", db.outbox, async () => {
        for (const e of batch) {
          const attempts = e.attempts + 1;
          await db.outbox.update(e.seq!, {
            attempts,
            next_attempt_at: now + backoffMs(attempts),
            last_error: err instanceof Error ? err.message : String(err),
          });
        }
      });
      break; // pertahankan urutan kausal: jangan kirim batch berikutnya
    }
  }
  return { pushed, failed, conflicts, remaining: await db.outbox.count() };
}

/** Transport HTTP default ke Route Handler Next.js. */
export const httpTransport: SyncTransport = {
  async push(batch) {
    const res = await fetch("/api/sync/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        changes: batch.map((e) => ({
          idempotency_key: e.idempotency_key,
          table: e.table,
          op: e.op,
          sync_version: e.sync_version,
          payload: e.payload,
        })),
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as PushResult;
  },
};
