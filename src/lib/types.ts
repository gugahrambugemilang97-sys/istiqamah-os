/**
 * Tipe domain yang mencerminkan skema PostgreSQL Istiqamah OS.
 * Nama kolom dibiarkan snake_case agar payload sinkronisasi identik
 * antara Dexie (lokal) dan PostgreSQL (cloud).
 */

export type UUID = string;
/** Tanggal lokal format YYYY-MM-DD */
export type DateKey = string;

export const CALCULATION_METHODS = ["KEMENAG", "MWL", "UMM_AL_QURA", "ISNA"] as const;
export type CalculationMethodCode = (typeof CALCULATION_METHODS)[number];

export type MadhabAsr = "SHAFI" | "HANAFI";

export const FARDHU_PRAYERS = ["fajr", "dhuhr", "asr", "maghrib", "isha"] as const;
export type FardhuPrayer = (typeof FARDHU_PRAYERS)[number];

export const EXECUTION_STATUSES = [
  "AWAL_WAKTU",
  "JAMAAH_MASJID",
  "MUNFARID",
  "QADHA",
  "JAMAK_QASHAR",
  "UDZUR_EXEMPT",
  "MISSED",
] as const;
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];

export type HabitCategory =
  | "FARDHU"
  | "RAWATIB"
  | "SUNNAH_PRAYER"
  | "DZIKIR"
  | "FASTING"
  | "SEDEKAH"
  | "CUSTOM";

export const ANCHOR_BLOCKS = [
  "FAJR_SYURUQ",
  "DHUHA_DHUHR",
  "DHUHR_ASR",
  "ASR_MAGHRIB",
  "MAGHRIB_ISHA",
  "AFTER_ISHA",
] as const;
export type AnchorBlock = (typeof ANCHOR_BLOCKS)[number];

export type IhtiyathMinutes = Record<FardhuPrayer, number>;

export interface SyncMeta {
  sync_version: number;
  deleted_at?: string | null;
  client_updated_at?: string;
}

export interface UserFikihSettings {
  user_id: UUID;
  calculation_method: CalculationMethodCode;
  madhab_asr: MadhabAsr;
  hijri_offset: number; // -2..2
  ihtiyath_minutes: IhtiyathMinutes;
  safar_threshold_km: number;
  auto_dark_mode_maghrib: boolean;
  active_modules: { tahfidz: boolean; zakat: boolean; productivity: boolean; family: boolean };
  /* Field lokal-saja (tidak pernah dikirim ke server: prinsip lokasi tetap di perangkat) */
  local_latitude?: number;
  local_longitude?: number;
  local_city_label?: string;
  local_gender?: "MALE" | "FEMALE";
  sync_version: number;
  updated_at: string;
}

export interface UdzurCycle extends SyncMeta {
  id: UUID;
  user_id: UUID;
  start_date: DateKey;
  end_date?: DateKey | null;
  cycle_type: "HAID" | "NIFAS" | "ISTIHADHAH";
  encrypted_notes?: string | null;
  iv?: string | null;
}

export interface SafarSession extends SyncMeta {
  id: UUID;
  user_id: UUID;
  origin_city?: string | null;
  destination_city?: string | null;
  distance_km: number;
  started_at: string;
  ended_at?: string | null;
  is_active: 0 | 1; // Dexie tidak bisa meng-index boolean; 0/1 dipetakan ke BOOLEAN saat sync
}

export interface HabitDefinition extends SyncMeta {
  id: UUID;
  user_id?: UUID | null;
  category: HabitCategory;
  code: string;
  title: string;
  anchor_prayer?: FardhuPrayer | null;
  weight_score: number;
  is_exempt_during_haid: boolean;
  is_active: boolean;
}

export interface IbadahLog extends SyncMeta {
  id: UUID;
  user_id: UUID;
  family_profile_id: UUID | ""; // "" = pengguna utama (agar bisa masuk compound index)
  habit_id: UUID;
  log_date: DateKey;
  hijri_date: string;
  execution_status: ExecutionStatus;
  khusyuk_rating?: number | null;
  numeric_value?: number | null;
  idempotency_key: string;
}

export interface PrayerAnchoredTask extends SyncMeta {
  id: UUID;
  user_id: UUID;
  title: string;
  task_date: DateKey;
  anchor_block: AnchorBlock;
  offset_minutes: number;
  duration_minutes: number;
  external_calendar_event_id?: string | null;
  is_completed: boolean;
}

export interface TahfidzSrsCard extends SyncMeta {
  id: UUID;
  user_id: UUID;
  surah_number: number;
  ayah_start: number;
  ayah_end: number;
  mastery_level: "BARU" | "RAGU" | "MUTQIN";
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  mutasyabihat_refs: { surah: number; ayah: number }[];
  last_reviewed_at?: string | null;
  next_review_at: string;
}

export type JournalType = "TADABBUR_AYAT" | "KAJIAN_NOTE" | "MUHASABAH_MALAM";

export interface TadabburJournal extends SyncMeta {
  id: UUID;
  user_id: UUID;
  entry_type: JournalType;
  surah_number?: number | null;
  ayah_number?: number | null;
  encrypted_content: string;
  iv: string;
  converted_habit_id?: UUID | null;
}

/** Isi jurnal setelah didekripsi */
export interface JournalContent {
  title: string;
  body: string;
  /** Jawaban prompt muhasabah (opsional) */
  answers?: Record<string, string>;
}

export interface ZakatPortfolio extends SyncMeta {
  id: UUID;
  user_id: UUID;
  asset_type: "EMAS_PERAK" | "TABUNGAN_DEPOSITO" | "SAHAM_REKSADANA" | "PERNIAGAAN" | "PENGHASILAN";
  encrypted_amount: string;
  iv: string;
  nisab_reached_date?: DateKey | null;
  next_haul_due_date?: DateKey | null;
  is_paid_current_cycle: boolean;
  updated_at: string;
}
