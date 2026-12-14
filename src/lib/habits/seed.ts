import type { HabitDefinition } from "../types";
import { getDb } from "../db/schema";

/** ID deterministik agar seed idempoten lintas perangkat (sama di semua instalasi). */
const hid = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;

const base = { user_id: null, sync_version: 1, is_active: true, deleted_at: null } as const;
/** Amalan yang dicatat tapi BUKAN target default (tidak masuk pembagi indeks).
 * Pengguna dapat menjadikannya target di modul manajemen habit (Fase 2). */
const optional = { ...base, is_active: false } as const;

export const DEFAULT_HABITS: HabitDefinition[] = [
  { ...base, id: hid(1), category: "FARDHU", code: "FARDHU_FAJR", title: "Subuh", anchor_prayer: "fajr", weight_score: 10, is_exempt_during_haid: true },
  { ...base, id: hid(2), category: "FARDHU", code: "FARDHU_DHUHR", title: "Dzuhur", anchor_prayer: "dhuhr", weight_score: 10, is_exempt_during_haid: true },
  { ...base, id: hid(3), category: "FARDHU", code: "FARDHU_ASR", title: "Ashar", anchor_prayer: "asr", weight_score: 10, is_exempt_during_haid: true },
  { ...base, id: hid(4), category: "FARDHU", code: "FARDHU_MAGHRIB", title: "Maghrib", anchor_prayer: "maghrib", weight_score: 10, is_exempt_during_haid: true },
  { ...base, id: hid(5), category: "FARDHU", code: "FARDHU_ISHA", title: "Isya", anchor_prayer: "isha", weight_score: 10, is_exempt_during_haid: true },
  { ...optional, id: hid(10), category: "RAWATIB", code: "QABLIYAH_FAJR", title: "Qabliyah Subuh", anchor_prayer: "fajr", weight_score: 4, is_exempt_during_haid: true },
  { ...optional, id: hid(11), category: "SUNNAH_PRAYER", code: "DHUHA", title: "Dhuha", anchor_prayer: null, weight_score: 4, is_exempt_during_haid: true },
  { ...optional, id: hid(12), category: "SUNNAH_PRAYER", code: "WITIR", title: "Witir", anchor_prayer: "isha", weight_score: 4, is_exempt_during_haid: true },
  { ...base, id: hid(20), category: "DZIKIR", code: "DZIKIR_PAGI", title: "Dzikir Pagi", anchor_prayer: "fajr", weight_score: 3, is_exempt_during_haid: false },
  { ...base, id: hid(21), category: "DZIKIR", code: "DZIKIR_PETANG", title: "Dzikir Petang", anchor_prayer: "asr", weight_score: 3, is_exempt_during_haid: false },
  { ...optional, id: hid(22), category: "DZIKIR", code: "ISTIGHFAR", title: "Istighfar 100×", anchor_prayer: null, weight_score: 2, is_exempt_during_haid: false },
  { ...optional, id: hid(30), category: "SEDEKAH", code: "SEDEKAH", title: "Sedekah", anchor_prayer: null, weight_score: 2, is_exempt_during_haid: false },
  { ...optional, id: hid(40), category: "CUSTOM", code: "KAJIAN", title: "Menyimak kajian", anchor_prayer: null, weight_score: 2, is_exempt_during_haid: false },
];

/** Seed habit bawaan bila belum ada (tidak menimpa perubahan pengguna). */
export async function ensureSeedHabits() {
  const db = getDb();
  await db.transaction("rw", db.habit_definitions, async () => {
    for (const h of DEFAULT_HABITS) {
      if (!(await db.habit_definitions.get(h.id))) await db.habit_definitions.put(h);
    }
  });
}
