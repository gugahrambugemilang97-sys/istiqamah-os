import type { Table } from "dexie";
import { getDb, type SyncTable } from "./schema";
import { uuid } from "../uuid";
import type {
  ExecutionStatus,
  HabitDefinition,
  IbadahLog,
  PrayerAnchoredTask,
  SafarSession,
  UdzurCycle,
  UserFikihSettings,
} from "../types";
import { encryptString, decryptString, keyring } from "../crypto/e2ee";

export const LOCAL_USER_ID = "00000000-0000-4000-8000-000000000001";

const nowIso = () => new Date().toISOString();

/** Tabel yang memiliki kolom `client_updated_at` di skema PostgreSQL */
const TABLES_WITH_CLIENT_TS = new Set<SyncTable>(["udzur_cycles", "ibadah_logs", "tadabbur_journals"]);

/**
 * Menulis record + entri outbox dalam SATU transaksi IndexedDB (atomik):
 * tidak mungkin ada perubahan lokal yang lolos dari antrean sinkronisasi.
 * `sync_version` dinaikkan setiap mutasi (optimistic concurrency di server).
 */
export async function mutate<T extends { sync_version: number }>(
  table: SyncTable,
  pk: string,
  next: T,
  op: "UPSERT" | "DELETE" = "UPSERT",
): Promise<T> {
  const db = getDb();
  const tbl = db.table(table) as Table<T, string>;
  return db.transaction("rw", tbl, db.outbox, async () => {
    const prev = await tbl.get(pk);
    const record: T = {
      ...next,
      sync_version: (prev?.sync_version ?? 0) + 1,
      ...(op === "DELETE" ? { deleted_at: nowIso() } : {}),
      ...(TABLES_WITH_CLIENT_TS.has(table) ? { client_updated_at: nowIso() } : {}),
    };
    await tbl.put(record);
    await db.outbox.add({
      idempotency_key: `${table}:${pk}:v${record.sync_version}:${uuid()}`,
      table,
      record_id: pk,
      op,
      payload: stripLocalOnly(table, record as unknown as Record<string, unknown>),
      sync_version: record.sync_version,
      created_at: nowIso(),
      attempts: 0,
      next_attempt_at: 0,
    });
    return record;
  });
}

/** Field `local_*` (lokasi, gender lokal) tidak pernah keluar dari perangkat. */
export function stripLocalOnly(table: SyncTable, rec: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (k.startsWith("local_")) continue;
    out[k] = v;
  }
  if (table === "safar_sessions" && "is_active" in out) out.is_active = out.is_active === 1;
  if (table === "ibadah_logs" && out.family_profile_id === "") out.family_profile_id = null;
  return out;
}

/* ---------------- Settings ---------------- */

/**
 * Ihtiyath preset Kemenag. Dzuhur 3 menit (bukan 2 seperti default SQL) karena
 * hasil itulah yang cocok dengan tabel resmi Bimas Islam (lihat tests/kemenag-calibration).
 */
export const KEMENAG_IHTIYATH = { fajr: 2, dhuhr: 3, asr: 2, maghrib: 2, isha: 2 };

export const DEFAULT_SETTINGS: UserFikihSettings = {
  user_id: LOCAL_USER_ID,
  calculation_method: "KEMENAG",
  madhab_asr: "SHAFI",
  hijri_offset: 0,
  ihtiyath_minutes: KEMENAG_IHTIYATH,
  safar_threshold_km: 85,
  auto_dark_mode_maghrib: true,
  active_modules: { tahfidz: true, zakat: true, productivity: true, family: false },
  // Default: Monas, Jakarta (hanya disimpan lokal)
  local_latitude: -6.1754,
  local_longitude: 106.8272,
  local_city_label: "Jakarta",
  sync_version: 0,
  updated_at: new Date(0).toISOString(),
};

export async function getSettings(): Promise<UserFikihSettings> {
  return (await getDb().user_fikih_settings.get(LOCAL_USER_ID)) ?? DEFAULT_SETTINGS;
}

export async function saveSettings(patch: Partial<UserFikihSettings>) {
  const cur = await getSettings();
  const hijri = patch.hijri_offset ?? cur.hijri_offset;
  if (hijri < -2 || hijri > 2) throw new Error("hijri_offset harus di antara -2 dan 2");
  return mutate("user_fikih_settings", LOCAL_USER_ID, { ...cur, ...patch, updated_at: nowIso() });
}

/* ---------------- Ibadah logs ---------------- */

export async function upsertIbadahLog(input: {
  habit: HabitDefinition;
  log_date: string;
  hijri_date: string;
  execution_status: ExecutionStatus;
  khusyuk_rating?: number | null;
  numeric_value?: number | null;
  family_profile_id?: string;
}): Promise<IbadahLog> {
  const db = getDb();
  const fam = input.family_profile_id ?? "";
  const existing = await db.ibadah_logs
    .where("[user_id+family_profile_id+habit_id+log_date]")
    .equals([LOCAL_USER_ID, fam, input.habit.id, input.log_date])
    .first();
  if (input.khusyuk_rating != null && (input.khusyuk_rating < 1 || input.khusyuk_rating > 5)) {
    throw new Error("khusyuk_rating harus 1–5");
  }
  const id = existing?.id ?? uuid();
  const rec: IbadahLog = {
    id,
    user_id: LOCAL_USER_ID,
    family_profile_id: fam,
    habit_id: input.habit.id,
    log_date: input.log_date,
    hijri_date: input.hijri_date,
    execution_status: input.execution_status,
    khusyuk_rating: input.khusyuk_rating ?? existing?.khusyuk_rating ?? null,
    numeric_value: input.numeric_value ?? existing?.numeric_value ?? null,
    // Kunci idempoten stabil per (habit, tanggal, profil): retry tidak menggandakan log di server
    idempotency_key: existing?.idempotency_key ?? `log:${LOCAL_USER_ID}:${fam || "self"}:${input.habit.id}:${input.log_date}`,
    sync_version: existing?.sync_version ?? 0,
    deleted_at: null,
  };
  return mutate("ibadah_logs", id, rec);
}

export async function deleteIbadahLog(log: IbadahLog) {
  return mutate("ibadah_logs", log.id, log, "DELETE");
}

/* ---------------- Udzur & Safar ---------------- */

export async function startUdzur(type: UdzurCycle["cycle_type"], start_date: string, note?: string) {
  const id = uuid();
  let encrypted_notes: string | null = null;
  let iv: string | null = null;
  if (note) {
    const key = keyring.get();
    if (!key) throw new Error("Buka kunci privasi dulu untuk menyimpan catatan terenkripsi");
    const sealed = await encryptString(key, note, `udzur_cycles:${id}:encrypted_notes`);
    encrypted_notes = sealed.ciphertext;
    iv = sealed.iv;
  }
  return mutate<UdzurCycle>("udzur_cycles", id, {
    id,
    user_id: LOCAL_USER_ID,
    start_date,
    end_date: null,
    cycle_type: type,
    encrypted_notes,
    iv,
    sync_version: 0,
    deleted_at: null,
  });
}

export async function readUdzurNote(c: UdzurCycle): Promise<string | null> {
  const key = keyring.get();
  if (!key || !c.encrypted_notes || !c.iv) return null;
  return decryptString(key, { ciphertext: c.encrypted_notes, iv: c.iv }, `udzur_cycles:${c.id}:encrypted_notes`);
}

export async function endUdzur(c: UdzurCycle, end_date: string) {
  return mutate<UdzurCycle>("udzur_cycles", c.id, { ...c, end_date });
}

export async function activeUdzur(today: string): Promise<UdzurCycle | undefined> {
  const all = await getDb().udzur_cycles.toArray();
  return all.find(
    (c) => !c.deleted_at && c.cycle_type !== "ISTIHADHAH" && c.start_date <= today && (!c.end_date || c.end_date >= today),
  );
}

export async function startSafar(input: { distance_km: number; origin_city?: string; destination_city?: string }) {
  const id = uuid();
  return mutate<SafarSession>("safar_sessions", id, {
    id,
    user_id: LOCAL_USER_ID,
    origin_city: input.origin_city ?? null,
    destination_city: input.destination_city ?? null,
    distance_km: Math.round(input.distance_km),
    started_at: nowIso(),
    ended_at: null,
    is_active: 1,
    sync_version: 0,
  });
}

export async function endSafar(s: SafarSession) {
  return mutate<SafarSession>("safar_sessions", s.id, { ...s, is_active: 0, ended_at: nowIso() });
}

export async function activeSafar(): Promise<SafarSession | undefined> {
  return getDb().safar_sessions.where("is_active").equals(1).first();
}

/* ---------------- Tasks ---------------- */

export async function addTask(t: Omit<PrayerAnchoredTask, "id" | "user_id" | "sync_version" | "is_completed">) {
  if (!t.title.trim()) throw new Error("Judul tugas wajib diisi");
  if (t.title.length > 200) throw new Error("Judul maksimal 200 karakter");
  const id = uuid();
  return mutate<PrayerAnchoredTask>("prayer_anchored_tasks", id, {
    ...t,
    id,
    user_id: LOCAL_USER_ID,
    is_completed: false,
    sync_version: 0,
    deleted_at: null,
  });
}

export async function updateTask(t: PrayerAnchoredTask, patch: Partial<PrayerAnchoredTask>) {
  return mutate<PrayerAnchoredTask>("prayer_anchored_tasks", t.id, { ...t, ...patch });
}

export async function deleteTask(t: PrayerAnchoredTask) {
  return mutate<PrayerAnchoredTask>("prayer_anchored_tasks", t.id, t, "DELETE");
}
