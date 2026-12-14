import { computePrayerSchedule } from "@/lib/fikih/prayer-times";
import type { PrayerSettings } from "@/lib/fikih/prayer-times";

export const JAKARTA = { latitude: -6.1754, longitude: 106.8272 };
export const KEMENAG: PrayerSettings = {
  method: "KEMENAG",
  madhab: "SHAFI",
  ihtiyath: { fajr: 2, dhuhr: 2, asr: 2, maghrib: 2, isha: 2 },
};
export const ZERO_IHTIYATH = { fajr: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 };

/** Waktu lokal WIB → Date */
export const at = (y: number, m: number, d: number, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
export const hm = (d: Date) => d.getHours() * 60 + d.getMinutes();
export const jakartaSchedule = (y: number, m: number, d: number, s = KEMENAG) =>
  computePrayerSchedule(at(y, m, d, 12), JAKARTA, s);
