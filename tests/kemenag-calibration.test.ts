import { describe, expect, it } from "vitest";
import { computePrayerSchedule } from "@/lib/fikih/prayer-times";
import { KEMENAG_IHTIYATH } from "@/lib/db/repo";
import { JAKARTA, at } from "./helpers";

/**
 * Referensi: jadwal Kota Jakarta Desember 2026, Bimas Islam Kemenag RI
 * (dikutip via liputan6.com/jadwal-sholat/kota-jakarta/2026/12, diakses 15 Des 2026).
 * Kolom: Subuh, Dhuha, Dzuhur, Ashar, Maghrib, Isya.
 */
const KEMENAG_JAKARTA: Record<number, string[]> = {
  1: ["04:06", "05:54", "11:45", "15:10", "17:58", "19:13"],
  14: ["04:10", "05:59", "11:51", "15:17", "18:05", "19:20"],
  15: ["04:10", "05:59", "11:51", "15:17", "18:05", "19:21"],
  31: ["04:18", "06:07", "11:59", "15:25", "18:13", "19:28"],
};
const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const dMin = (d: Date) => d.getHours() * 60 + d.getMinutes();

describe("kalibrasi Kemenag (Jakarta, Desember 2026)", () => {
  for (const [day, ref] of Object.entries(KEMENAG_JAKARTA)) {
    it(`${day} Desember: semua waktu dalam ±1 menit dari tabel resmi`, () => {
      const s = computePrayerSchedule(at(2026, 12, Number(day), 12), JAKARTA, {
        method: "KEMENAG",
        madhab: "SHAFI",
        ihtiyath: KEMENAG_IHTIYATH,
      });
      const ours = [s.fajr, s.dhuhaStart, s.dhuhr, s.asr, s.maghrib, s.isha].map(dMin);
      ours.forEach((m, i) => expect(Math.abs(m - toMin(ref[i]))).toBeLessThanOrEqual(1));
    });
  }

  it("total selisih 24 nilai ≤ 4 menit (mayoritas tepat)", () => {
    let total = 0;
    for (const [day, ref] of Object.entries(KEMENAG_JAKARTA)) {
      const s = computePrayerSchedule(at(2026, 12, Number(day), 12), JAKARTA, { method: "KEMENAG", madhab: "SHAFI", ihtiyath: KEMENAG_IHTIYATH });
      [s.fajr, s.dhuhaStart, s.dhuhr, s.asr, s.maghrib, s.isha].forEach((d, i) => (total += Math.abs(dMin(d) - toMin(ref[i]))));
    }
    expect(total).toBeLessThanOrEqual(4);
  });
});
