/**
 * Sinkronisasi cloud zero-knowledge.
 *
 * Setiap payload outbox dienkripsi utuh dengan master key (AES-256-GCM) dan
 * diikat ke (tabel, id record) lewat AAD sebelum meninggalkan perangkat.
 * Server hanya menyimpan amplop; perangkat lain dengan passphrase yang sama
 * membuka master key dari vault, lalu mendekripsi saat pull.
 */
import type { Table } from "dexie";
import { getDb, SYNC_TABLES, type OutboxEntry, type SyncTable } from "../db/schema";
import { decryptString, encryptString, keyring, type WrappedVault } from "../crypto/e2ee";
import { flushOutbox, type SyncTransport } from "./outbox";
import { DEFAULT_SETTINGS } from "../db/repo";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

export const envelopeAad = (table: string, recordId: string) => `sync:${table}:${recordId}`;

export function encryptedTransport(key: CryptoKey): SyncTransport {
  return {
    async push(batch: OutboxEntry[]) {
      const changes = await Promise.all(
        batch.map(async (e) => {
          const sealed = await encryptString(key, JSON.stringify(e.payload), envelopeAad(e.table, e.record_id));
          return {
            idempotency_key: e.idempotency_key,
            table: e.table,
            record_id: e.record_id,
            op: e.op,
            sync_version: e.sync_version,
            ciphertext: sealed.ciphertext,
            iv: sealed.iv,
          };
        }),
      );
      return api("/api/sync/push", { body: { changes } });
    },
  };
}

export interface RemoteChange {
  table: string;
  record_id: string;
  version: number;
  ciphertext: string;
  iv: string;
  deleted: boolean;
  seq: number;
}

/** Kembalikan representasi lokal (kebalikan dari stripLocalOnly). */
function toLocal(table: SyncTable, rec: Record<string, unknown>, local?: Record<string, unknown>) {
  const out: Record<string, unknown> = { ...rec };
  if (table === "safar_sessions") out.is_active = rec.is_active ? 1 : 0;
  if (table === "ibadah_logs" && rec.family_profile_id == null) out.family_profile_id = "";
  if (table === "user_fikih_settings") {
    // Lokasi tidak pernah disinkronkan: pertahankan milik perangkat ini (atau default)
    const base = (local ?? DEFAULT_SETTINGS) as Record<string, unknown>;
    for (const [k, v] of Object.entries(base)) if (k.startsWith("local_")) out[k] = v;
  }
  return out;
}

/**
 * Terapkan perubahan remote. Aturan: versi lebih tinggi menang; record yang
 * baru saja konflik (`force`) selalu mengambil versi server.
 */
export async function applyRemote(key: CryptoKey, changes: RemoteChange[], force: Set<string> = new Set()) {
  const db = getDb();
  let applied = 0;
  for (const c of changes) {
    if (!(SYNC_TABLES as readonly string[]).includes(c.table)) continue;
    const table = c.table as SyncTable;
    const rec = JSON.parse(await decryptString(key, { ciphertext: c.ciphertext, iv: c.iv }, envelopeAad(c.table, c.record_id)));
    const tbl = db.table(table) as Table<Record<string, unknown>, string>;
    const local = await tbl.get(c.record_id);
    const localVersion = Number(local?.sync_version ?? 0);
    if (local && localVersion >= c.version && !force.has(`${c.table}:${c.record_id}`)) continue;
    const next = toLocal(table, rec, local);
    next.sync_version = c.version;
    try {
      await tbl.put(next);
      applied++;
    } catch (e) {
      // Bentrok indeks unik (mis. log ganda hari yang sama dari dua perangkat): pakai versi server
      if (table === "ibadah_logs" && e instanceof Error && e.name === "ConstraintError") {
        const dup = await db.ibadah_logs
          .where("[user_id+family_profile_id+habit_id+log_date]")
          .equals([next.user_id as string, next.family_profile_id as string, next.habit_id as string, next.log_date as string])
          .first();
        if (dup) await db.ibadah_logs.delete(dup.id);
        await tbl.put(next);
        applied++;
      } else throw e;
    }
  }
  return applied;
}

export async function getCursor(): Promise<number> {
  return (await getDb().sync_state.get("cursor"))?.last_pulled_version ?? 0;
}

async function setCursor(n: number) {
  await getDb().sync_state.put({ key: "cursor", last_pulled_version: n, last_synced_at: new Date().toISOString() });
}

export interface SyncResult {
  pushed: number;
  pulled: number;
  conflicts: number;
  remaining: number;
}

let running: Promise<SyncResult> | null = null;

/** Satu siklus sinkronisasi: push outbox terenkripsi, lalu pull delta. */
export function syncNow(): Promise<SyncResult> {
  if (running) return running;
  running = (async () => {
    const key = keyring.get();
    if (!key) throw new Error("Buka kunci privasi untuk menyinkronkan");
    const push = await flushOutbox(encryptedTransport(key));
    const force = new Set(push.conflictKeys);
    let cursor = await getCursor();
    let pulled = 0;
    for (let i = 0; i < 20; i++) {
      const r = await api<{ changes: RemoteChange[]; cursor: number; has_more: boolean }>(`/api/sync/pull?since=${cursor}`);
      pulled += await applyRemote(key, r.changes, force);
      cursor = r.cursor;
      await setCursor(cursor);
      if (!r.has_more) break;
    }
    return { pushed: push.pushed, pulled, conflicts: push.conflicts, remaining: push.remaining };
  })().finally(() => {
    running = null;
  });
  return running;
}

/* ---------------- Akun & vault ---------------- */

export interface CloudUser {
  id: string;
  email: string;
  full_name: string;
  has_vault: boolean;
}

const ACCOUNT_KEY = "cloud-account";

export function cachedAccount(): CloudUser | null {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNT_KEY) ?? "null");
  } catch {
    return null;
  }
}

export function cacheAccount(u: CloudUser | null) {
  if (u) localStorage.setItem(ACCOUNT_KEY, JSON.stringify(u));
  else localStorage.removeItem(ACCOUNT_KEY);
}

export type VaultReconcile =
  | { status: "OK" }
  | { status: "DOWNLOADED" } // perangkat baru: vault akun disimpan, tinggal buka dengan passphrase
  | { status: "UPLOADED" }
  | { status: "NEED_PASSPHRASE" } // belum ada vault di mana pun
  | { status: "MISMATCH" }; // perangkat ini punya vault lain

/** Menyelaraskan vault lokal dengan vault akun setelah masuk. */
export async function reconcileVault(): Promise<VaultReconcile> {
  const db = getDb();
  const local = await db.vault.get("vault");
  const { vault: remote } = await api<{ vault: WrappedVault | null }>("/api/vault");
  if (remote && !local) {
    await db.vault.put({ key: "vault", ...remote });
    keyring.lock();
    return { status: "DOWNLOADED" };
  }
  if (remote && local) return remote.salt === local.salt ? { status: "OK" } : { status: "MISMATCH" };
  if (!remote && local) {
    const { key: _k, ...wrapped } = local;
    void _k;
    await api("/api/vault", { method: "PUT", body: { vault: wrapped } });
    return { status: "UPLOADED" };
  }
  return { status: "NEED_PASSPHRASE" };
}

/** Sinyal Halaqah: hanya daftar shalat fardhu yang SUDAH ditunaikan hari ini. */
export async function sendHalaqahSignals(date: string, prayers: string[]) {
  if (!prayers.length) return;
  await api("/api/halaqah/signal", { body: { date, prayers } });
}
