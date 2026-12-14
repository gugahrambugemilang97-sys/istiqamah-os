import { lastNDays } from "../dates";
import type { DateKey, HabitCategory, HabitDefinition, IbadahLog } from "../types";
import { STATUS_SCORE_FACTOR } from "./ibadah-status";

/** Kategori yang dilonggarkan saat safar (rukhsah: target sunnah tidak dituntut). */
export const SAFAR_RELAXED_CATEGORIES: HabitCategory[] = ["RAWATIB", "SUNNAH_PRAYER", "DZIKIR", "FASTING"];

export interface DateRange {
  start: DateKey;
  end?: DateKey | null; // null = masih berlangsung
}

export interface IndexInput {
  habits: HabitDefinition[];
  logs: IbadahLog[];
  /** Tanggal akhir jendela (biasanya hari ini) */
  today: DateKey;
  windowDays?: number;
  /** Awal pelacakan (log pertama). Hari sebelum ini tidak dihitung, agar pengguna
   * baru tidak langsung mendapat indeks rendah karena 29 hari "kosong". */
  trackingStart?: DateKey | null;
  udzurRanges?: DateRange[];
  safarRanges?: DateRange[];
}

export interface DayBreakdown {
  date: DateKey;
  earned: number;
  target: number;
}

export interface IndexResult {
  /** 0..100, atau null bila belum ada target aktif sama sekali */
  percent: number | null;
  earned: number;
  target: number;
  excludedUdzur: number;
  excludedSafar: number;
  days: DayBreakdown[];
}

const inRanges = (d: DateKey, ranges: DateRange[] = []) =>
  ranges.some((r) => d >= r.start && (!r.end || d <= r.end));

/**
 * Indeks Istiqamah (30-Day Rolling Score):
 *   Indeks (%) = Σ skor amal terlaksana / Σ skor target aktif non-udzur × 100
 *
 * Aturan pembagi (denominator):
 * - Log berstatus UDZUR_EXEMPT, atau hari dalam siklus haid/nifas untuk amalan
 *   `is_exempt_during_haid`, dikeluarkan dari pembagi.
 * - Saat safar, amalan sunnah (SAFAR_RELAXED_CATEGORIES) yang TIDAK dikerjakan
 *   dikeluarkan dari pembagi; bila tetap dikerjakan, dihitung normal (bonus adil).
 * - Hari ini: amalan yang belum dicatat belum dihitung (belum jatuh tempo),
 *   agar indeks tidak turun hanya karena hari belum selesai.
 * - Tidak pernah ada reset ke nol: satu hari terlewat hanya menggeser rasio.
 */
export function computeIstiqamahIndex(input: IndexInput): IndexResult {
  const windowDays = input.windowDays ?? 30;
  const days = lastNDays(input.today, windowDays);
  const active = input.habits.filter((h) => h.is_active && !h.deleted_at);
  const logMap = new Map<string, IbadahLog>();
  for (const l of input.logs) {
    if (l.deleted_at || l.family_profile_id) continue; // hanya profil utama
    logMap.set(`${l.habit_id}|${l.log_date}`, l);
  }

  let earned = 0;
  let target = 0;
  let excludedUdzur = 0;
  let excludedSafar = 0;
  const breakdown: DayBreakdown[] = [];

  for (const day of days) {
    const isUdzur = inRanges(day, input.udzurRanges);
    const isSafar = inRanges(day, input.safarRanges);
    let dEarned = 0;
    let dTarget = 0;
    if (input.trackingStart && day < input.trackingStart) {
      breakdown.push({ date: day, earned: 0, target: 0 });
      continue;
    }
    for (const h of active) {
      const log = logMap.get(`${h.id}|${day}`);
      const weight = h.weight_score;
      if (log?.execution_status === "UDZUR_EXEMPT" || (isUdzur && h.is_exempt_during_haid)) {
        excludedUdzur += weight;
        continue;
      }
      const factor = log ? STATUS_SCORE_FACTOR[log.execution_status] : 0;
      if (isSafar && SAFAR_RELAXED_CATEGORIES.includes(h.category) && factor === 0) {
        excludedSafar += weight;
        continue;
      }
      if (day === input.today && !log) continue;
      dTarget += weight;
      dEarned += weight * factor;
    }
    earned += dEarned;
    target += dTarget;
    breakdown.push({ date: day, earned: dEarned, target: dTarget });
  }

  return {
    percent: target === 0 ? null : Math.round((earned / target) * 1000) / 10,
    earned,
    target,
    excludedUdzur,
    excludedSafar,
    days: breakdown,
  };
}
