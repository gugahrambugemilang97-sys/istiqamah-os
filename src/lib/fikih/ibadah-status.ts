import type { ExecutionStatus, FardhuPrayer } from "../types";
import { prayerWindowEnd, type DailyPrayerSchedule } from "./prayer-times";

/** Batas "awal waktu" untuk ketukan cepat: 30 menit pertama sejak masuk waktu. */
export const AWAL_WAKTU_WINDOW_MIN = 30;

/** Bobot skor per status untuk Indeks Istiqamah (asumsi produk, dapat dikalibrasi). */
export const STATUS_SCORE_FACTOR: Record<ExecutionStatus, number> = {
  AWAL_WAKTU: 1,
  JAMAAH_MASJID: 1,
  MUNFARID: 1,
  JAMAK_QASHAR: 1, // rukhsah safar bernilai penuh
  QADHA: 0.5, // kewajiban tertunaikan, namun di luar waktunya
  MISSED: 0,
  UDZUR_EXEMPT: 0, // tidak dihitung sama sekali (dikeluarkan dari pembagi)
};

export const STATUS_LABELS: Record<ExecutionStatus, string> = {
  AWAL_WAKTU: "Awal Waktu",
  JAMAAH_MASJID: "Jamaah Masjid",
  MUNFARID: "Munfarid",
  QADHA: "Qadha",
  JAMAK_QASHAR: "Jamak/Qashar",
  UDZUR_EXEMPT: "Udzur",
  MISSED: "Terlewat",
};

export type TapResult =
  | { ok: true; status: ExecutionStatus }
  | { ok: false; reason: "BELUM_MASUK_WAKTU" };

/**
 * Status default untuk log 1 ketukan. Prinsip compassionate: ketukan setelah
 * waktunya lewat tetap dianggap MUNFARID (pengguna mungkin lupa mencatat),
 * bukan QADHA. Detail yang lebih tepat diubah lewat long-press.
 */
export function defaultStatusForTap(
  prayer: FardhuPrayer,
  schedule: DailyPrayerSchedule,
  now: Date,
  opts: { safarActive?: boolean } = {},
): TapResult {
  const start = schedule[prayer].getTime();
  const t = now.getTime();
  if (t < start) return { ok: false, reason: "BELUM_MASUK_WAKTU" };
  if (opts.safarActive && prayer !== "fajr") return { ok: true, status: "JAMAK_QASHAR" };
  const end = prayerWindowEnd(schedule, prayer).getTime();
  if (t <= end && t - start <= AWAL_WAKTU_WINDOW_MIN * 60000) {
    return { ok: true, status: "AWAL_WAKTU" };
  }
  return { ok: true, status: "MUNFARID" };
}
