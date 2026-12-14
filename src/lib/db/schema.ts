import Dexie, { type EntityTable } from "dexie";
import type {
  HabitDefinition,
  IbadahLog,
  PrayerAnchoredTask,
  SafarSession,
  UdzurCycle,
  UserFikihSettings,
} from "../types";
import type { WrappedVault } from "../crypto/e2ee";

export type SyncOp = "UPSERT" | "DELETE";

/** Entri antrean outbox: setiap mutasi lokal dicatat di sini dalam transaksi yang sama. */
export interface OutboxEntry {
  seq?: number; // auto-increment, urutan kausal
  idempotency_key: string;
  table: SyncTable;
  record_id: string;
  op: SyncOp;
  payload: Record<string, unknown>;
  sync_version: number;
  created_at: string;
  attempts: number;
  next_attempt_at: number; // epoch ms (backoff)
  last_error?: string | null;
}

export interface SyncState {
  key: "cursor";
  /** Versi server tertinggi yang sudah ditarik (delta sync) */
  last_pulled_version: number;
  last_synced_at?: string | null;
}

export interface VaultRow extends WrappedVault {
  key: "vault";
}

export const SYNC_TABLES = [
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
] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

/**
 * Database lokal (Local Source of Truth). Tabel & kolom mencerminkan skema
 * PostgreSQL. Tabel modul fase berikutnya sudah dideklarasikan agar migrasi
 * versi Dexie tidak perlu memecah data pengguna nanti.
 */
export class IstiqamahDB extends Dexie {
  user_fikih_settings!: EntityTable<UserFikihSettings, "user_id">;
  habit_definitions!: EntityTable<HabitDefinition, "id">;
  ibadah_logs!: EntityTable<IbadahLog, "id">;
  udzur_cycles!: EntityTable<UdzurCycle, "id">;
  safar_sessions!: EntityTable<SafarSession, "id">;
  prayer_anchored_tasks!: EntityTable<PrayerAnchoredTask, "id">;
  family_profiles!: EntityTable<{ id: string; [k: string]: unknown }, "id">;
  puasa_qadha_ledger!: EntityTable<{ id: string; [k: string]: unknown }, "id">;
  quran_khatam_plans!: EntityTable<{ id: string; [k: string]: unknown }, "id">;
  tahfidz_srs_cards!: EntityTable<{ id: string; [k: string]: unknown }, "id">;
  tadabbur_journals!: EntityTable<{ id: string; [k: string]: unknown }, "id">;
  zakat_portfolios!: EntityTable<{ id: string; [k: string]: unknown }, "id">;
  outbox!: EntityTable<OutboxEntry, "seq">;
  sync_state!: EntityTable<SyncState, "key">;
  vault!: EntityTable<VaultRow, "key">;

  constructor(name = "istiqamah-os") {
    super(name);
    this.version(1).stores({
      user_fikih_settings: "user_id",
      habit_definitions: "id, code, category, is_active",
      // UNIQUE (user_id, family_profile_id, habit_id, log_date)
      ibadah_logs:
        "id, &idempotency_key, &[user_id+family_profile_id+habit_id+log_date], log_date, habit_id",
      udzur_cycles: "id, start_date, end_date",
      safar_sessions: "id, is_active, started_at",
      prayer_anchored_tasks: "id, task_date, anchor_block",
      family_profiles: "id, parent_user_id",
      puasa_qadha_ledger: "id, &[user_id+hijri_year]",
      quran_khatam_plans: "id, is_active",
      tahfidz_srs_cards: "id, next_review_at, surah_number",
      tadabbur_journals: "id, entry_type",
      zakat_portfolios: "id, asset_type",
      outbox: "++seq, &idempotency_key, table, next_attempt_at",
      sync_state: "key",
      vault: "key",
    });
  }
}

let _db: IstiqamahDB | null = null;
export function getDb(): IstiqamahDB {
  if (!_db) _db = new IstiqamahDB();
  return _db;
}
/** Hanya untuk tes */
export function setDb(db: IstiqamahDB | null) {
  _db = db;
}
