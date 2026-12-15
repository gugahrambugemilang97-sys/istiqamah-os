import { describe, expect, it } from "vitest";
import { computePrayerSchedule, currentPrayer, nextPrayer, qiblaDirection } from "@/lib/fikih/prayer-times";
import { JAKARTA, KEMENAG, ZERO_IHTIYATH, at, hm, jakartaSchedule } from "./helpers";

describe("jadwal shalat (Kemenag, Jakarta)", () => {
  const s = jakartaSchedule(2026, 12, 14);

  it("berada dalam rentang jadwal resmi Jakarta pertengahan Desember", () => {
    // Referensi Kemenag Jakarta pertengahan Desember: Subuh ±04:0x, Dzuhur ±11:5x,
    // Ashar ±15:1x–15:2x, Maghrib ±18:0x, Isya ±19:1x–19:2x (toleransi ±6 menit)
    expect(hm(s.fajr)).toBeGreaterThanOrEqual(3 * 60 + 58);
    expect(hm(s.fajr)).toBeLessThanOrEqual(4 * 60 + 10);
    expect(hm(s.dhuhr)).toBeGreaterThanOrEqual(11 * 60 + 45);
    expect(hm(s.dhuhr)).toBeLessThanOrEqual(12 * 60);
    expect(hm(s.asr)).toBeGreaterThanOrEqual(15 * 60 + 10);
    expect(hm(s.asr)).toBeLessThanOrEqual(15 * 60 + 30);
    expect(hm(s.maghrib)).toBeGreaterThanOrEqual(17 * 60 + 58);
    expect(hm(s.maghrib)).toBeLessThanOrEqual(18 * 60 + 12);
    expect(hm(s.isha)).toBeGreaterThanOrEqual(19 * 60 + 8);
    expect(hm(s.isha)).toBeLessThanOrEqual(19 * 60 + 30);
  });

  it("urutan waktu benar dan imsak 10 menit sebelum Subuh", () => {
    const order = [s.imsak, s.fajr, s.sunrise, s.dhuhaStart, s.dhuhr, s.asr, s.maghrib, s.isha, s.middleOfNight];
    for (let i = 1; i < order.length; i++) expect(order[i].getTime()).toBeGreaterThan(order[i - 1].getTime());
    expect(s.fajr.getTime() - s.imsak.getTime()).toBe(10 * 60000);
  });

  it("ihtiyath menggeser waktu sesuai menit yang diatur", () => {
    const zero = computePrayerSchedule(at(2026, 12, 14, 12), JAKARTA, { ...KEMENAG, ihtiyath: ZERO_IHTIYATH });
    for (const p of ["fajr", "dhuhr", "asr", "maghrib", "isha"] as const) {
      // Kemenag memakai pembulatan ke atas, jadi selisih tetap persis sama dengan ihtiyath
      expect(Math.round((s[p].getTime() - zero[p].getTime()) / 60000)).toBe(KEMENAG.ihtiyath[p]);
    }
  });

  it("Ashar madzhab Hanafi lebih akhir dari Syafi'i", () => {
    const hanafi = computePrayerSchedule(at(2026, 12, 14, 12), JAKARTA, { ...KEMENAG, madhab: "HANAFI" });
    expect(hanafi.asr.getTime() - s.asr.getTime()).toBeGreaterThan(30 * 60000);
  });

  it("metode berbeda menghasilkan Subuh berbeda (Kemenag 20° lebih awal dari ISNA 15°)", () => {
    const isna = computePrayerSchedule(at(2026, 12, 14, 12), JAKARTA, { ...KEMENAG, method: "ISNA" });
    expect(isna.fajr.getTime()).toBeGreaterThan(s.fajr.getTime());
    const mwl = computePrayerSchedule(at(2026, 12, 14, 12), JAKARTA, { ...KEMENAG, method: "MWL" });
    const uq = computePrayerSchedule(at(2026, 12, 14, 12), JAKARTA, { ...KEMENAG, method: "UMM_AL_QURA" });
    expect(mwl.fajr.getTime()).toBeGreaterThan(s.fajr.getTime());
    // Umm al-Qura: Isya = Maghrib + 90 menit (di luar Ramadhan)
    expect(Math.round((uq.isha.getTime() - uq.maghrib.getTime()) / 60000)).toBe(90);
  });

  it("current/next prayer", () => {
    expect(currentPrayer(s, at(2026, 12, 14, 13, 0))).toBe("dhuhr");
    expect(currentPrayer(s, at(2026, 12, 14, 9, 0))).toBeNull();
    expect(currentPrayer(s, at(2026, 12, 14, 2, 0))).toBe("isha");
    expect(nextPrayer(s, at(2026, 12, 14, 13, 0))?.prayer).toBe("asr");
    expect(nextPrayer(s, at(2026, 12, 14, 23, 0))).toBeNull();
  });

  it("arah kiblat Jakarta ±295° dari utara", () => {
    const q = qiblaDirection(JAKARTA);
    expect(q).toBeGreaterThan(294);
    expect(q).toBeLessThan(296);
  });
});
