import type { DailyPrayerSchedule } from "./prayer-times";
import { toHijri } from "./hijri";
import { fastingInfo, type FastingInfo } from "./fasting";
import { addDays, toDateKey } from "../dates";

export type ContextMode = "NORMAL" | "UDZUR" | "SAFAR";

export interface Momentum {
  code: "SEDEKAH_SUBUH" | "AL_KAHFI" | "SHALAWAT_JUMAT" | "DHUHA" | "TAHAJUD" | "PUASA_ESOK" | "SEDEKAH_JUMAT";
  title: string;
  hint: string;
}

export interface UiContext {
  mode: ContextMode;
  /** Tampilkan kartu shalat fardhu? (disembunyikan saat udzur haid/nifas) */
  showFardhuCards: boolean;
  /** Tampilkan target tilawah mushaf? */
  showMushafTilawah: boolean;
  /** Tampilkan pintasan jamak/qashar & kiblat */
  showSafarShortcuts: boolean;
  /** Target sunnah harian dilonggarkan */
  relaxSunnahTargets: boolean;
  /** Amal pengganti saat udzur */
  substituteAmal: { code: string; title: string; hint: string }[];
  momentum: Momentum[];
  fastingToday: FastingInfo[];
  /** Mode gelap otomatis (Maghrib → Subuh) */
  isNightTheme: boolean;
}

export interface ContextInput {
  now: Date;
  schedule: DailyPrayerSchedule;
  udzurActive: boolean;
  safarActive: boolean;
  hijriOffset?: number;
  autoDarkMode?: boolean;
}

export const UDZUR_SUBSTITUTES = [
  { code: "DZIKIR", title: "Dzikir pagi & petang", hint: "Tetap bernilai pahala penuh, dari hafalan atau aplikasi" },
  { code: "ISTIGHFAR", title: "Istighfar 100×", hint: "Gunakan tasbih digital" },
  { code: "SEDEKAH", title: "Sedekah", hint: "Materi maupun non-materi" },
  { code: "KAJIAN", title: "Menyimak kajian / murattal", hint: "Mendengar Al-Qur'an & ilmu tetap dianjurkan" },
  { code: "DOA", title: "Doa & shalawat", hint: "Waktu mustajab tetap terbuka" },
];

/**
 * Mesin konteks fikih: menentukan tampilan dashboard dari kondisi pengguna.
 * Prioritas: UDZUR > SAFAR > NORMAL. Momentum dihitung terpisah karena
 * sebagian tetap berlaku di semua mode (misal shalawat hari Jumat).
 */
export function resolveContext(input: ContextInput): UiContext {
  const { now, schedule } = input;
  const mode: ContextMode = input.udzurActive ? "UDZUR" : input.safarActive ? "SAFAR" : "NORMAL";
  const t = now.getTime();
  const day = now.getDay(); // 0 Ahad, 4 Kamis, 5 Jumat
  const todayKey = toDateKey(now);

  const momentum: Momentum[] = [];
  const afterFajr = t >= schedule.fajr.getTime() && t < schedule.dhuhr.getTime();
  if (afterFajr) {
    momentum.push({ code: "SEDEKAH_SUBUH", title: "Sedekah Subuh", hint: "Malaikat mendoakan orang yang bersedekah di pagi hari" });
  }
  if (mode !== "UDZUR" && t >= schedule.dhuhaStart.getTime() && t < schedule.dhuhr.getTime() - 10 * 60000) {
    momentum.push({ code: "DHUHA", title: "Waktu Dhuha", hint: "2–8 rakaat sebelum Dzuhur" });
  }
  const thursdayEvening = day === 4 && t >= schedule.maghrib.getTime();
  const fridayBeforeMaghrib = day === 5 && t < schedule.maghrib.getTime();
  if (thursdayEvening || fridayBeforeMaghrib) {
    momentum.push(
      mode === "UDZUR"
        ? { code: "AL_KAHFI", title: "Menyimak Al-Kahfi", hint: "Lewat murattal, tanpa menyentuh mushaf" }
        : { code: "AL_KAHFI", title: "Membaca Al-Kahfi", hint: "Sejak Kamis petang hingga Jumat Maghrib" },
    );
    momentum.push({ code: "SHALAWAT_JUMAT", title: "Perbanyak shalawat", hint: "Malam & hari Jumat" });
    if (fridayBeforeMaghrib) {
      momentum.push({ code: "SEDEKAH_JUMAT", title: "Sedekah hari Jumat", hint: "Hari terbaik dalam sepekan" });
    }
  }
  // Dini hari: sepertiga malam terakhir milik malam sebelumnya (≈ geser 24 jam).
  const prevLastThird = schedule.lastThirdOfNight.getTime() - 24 * 3600_000;
  if (mode === "NORMAL" && t >= prevLastThird && t < schedule.fajr.getTime()) {
    momentum.push({ code: "TAHAJUD", title: "Sepertiga malam terakhir", hint: "Waktu tahajud & doa mustajab" });
  }
  if (t >= schedule.maghrib.getTime()) {
    const tomorrow = fastingInfo(addDays(todayKey, 1), input.hijriOffset);
    const sunnah = tomorrow.filter((f) => f.kind !== "HARAM" && f.kind !== "RAMADHAN");
    if (sunnah.length && mode !== "UDZUR") {
      momentum.push({ code: "PUASA_ESOK", title: `Niat ${sunnah.map((s) => s.label).join(" & ")}`, hint: "Besok hari puasa sunnah" });
    }
  }

  const isNight =
    (input.autoDarkMode ?? true) && (t >= schedule.maghrib.getTime() || t < schedule.fajr.getTime());

  return {
    mode,
    showFardhuCards: mode !== "UDZUR",
    showMushafTilawah: mode !== "UDZUR",
    showSafarShortcuts: mode === "SAFAR",
    relaxSunnahTargets: mode === "SAFAR",
    substituteAmal: mode === "UDZUR" ? UDZUR_SUBSTITUTES : [],
    momentum,
    fastingToday: fastingInfo(todayKey, input.hijriOffset),
    isNightTheme: isNight,
  };
}

export { toHijri };
