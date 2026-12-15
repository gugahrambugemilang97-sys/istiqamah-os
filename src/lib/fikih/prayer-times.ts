import {
  CalculationMethod,
  CalculationParameters,
  Coordinates,
  Madhab,
  PrayerTimes,
  Qibla,
  Rounding,
  SunnahTimes,
} from "adhan";
import type { CalculationMethodCode, FardhuPrayer, IhtiyathMinutes, MadhabAsr } from "../types";

export interface PrayerSettings {
  method: CalculationMethodCode;
  madhab: MadhabAsr;
  ihtiyath: IhtiyathMinutes;
}

export interface Coords {
  latitude: number;
  longitude: number;
}

export interface DailyPrayerSchedule {
  date: Date;
  imsak: Date;
  fajr: Date;
  sunrise: Date;
  /** Awal waktu Dhuha: matahari setinggi 4,5° (± "setinggi tombak") + ihtiyath 2 menit, seperti tabel Kemenag */
  dhuhaStart: Date;
  dhuhr: Date;
  asr: Date;
  maghrib: Date;
  isha: Date;
  /** Tengah malam syar'i: pertengahan antara Maghrib dan Subuh berikutnya */
  middleOfNight: Date;
  lastThirdOfNight: Date;
}

export const METHOD_LABELS: Record<CalculationMethodCode, string> = {
  KEMENAG: "Kemenag RI (Subuh 20°, Isya 18°)",
  MWL: "Muslim World League (18°/17°)",
  UMM_AL_QURA: "Umm al-Qura, Makkah",
  ISNA: "ISNA, Amerika Utara (15°/15°)",
};

export const PRAYER_LABELS: Record<FardhuPrayer, string> = {
  fajr: "Subuh",
  dhuhr: "Dzuhur",
  asr: "Ashar",
  maghrib: "Maghrib",
  isha: "Isya",
};

/**
 * Parameter Kemenag RI: sudut Subuh 20° dan Isya 18° (adhan-js belum menyediakan
 * preset Kemenag, jadi dibangun dari metode "Other").
 */
export function buildParameters(settings: PrayerSettings): CalculationParameters {
  let params: CalculationParameters;
  switch (settings.method) {
    case "KEMENAG":
      params = CalculationMethod.Other();
      params.fajrAngle = 20;
      params.ishaAngle = 18;
      // Tabel Kemenag membulatkan ke atas (detik berapa pun = menit berikutnya)
      params.rounding = Rounding.Up;
      break;
    case "MWL":
      params = CalculationMethod.MuslimWorldLeague();
      break;
    case "UMM_AL_QURA":
      params = CalculationMethod.UmmAlQura();
      break;
    case "ISNA":
      params = CalculationMethod.NorthAmerica();
      break;
  }
  params.madhab = settings.madhab === "HANAFI" ? Madhab.Hanafi : Madhab.Shafi;
  // Ihtiyath (kehati-hatian) ditambahkan sebagai penyesuaian menit per waktu.
  params.adjustments.fajr = settings.ihtiyath.fajr;
  params.adjustments.dhuhr = settings.ihtiyath.dhuhr;
  params.adjustments.asr = settings.ihtiyath.asr;
  params.adjustments.maghrib = settings.ihtiyath.maghrib;
  params.adjustments.isha = settings.ihtiyath.isha;
  return params;
}

/** Semua kalkulasi 100% di perangkat: koordinat tidak pernah dikirim ke server. */
/** Ketinggian matahari untuk awal Dhuha (derajat) dan ihtiyath-nya (menit). */
export const DHUHA_SUN_ALTITUDE = 4.5;
export const DHUHA_IHTIYATH_MIN = 2;

/**
 * Waktu matahari mencapai ketinggian `DHUHA_SUN_ALTITUDE` di pagi hari.
 * Trik: adhan menghitung Subuh sebagai saat matahari berada `fajrAngle` derajat
 * DI BAWAH ufuk; sudut negatif berarti di atas ufuk.
 */
function dhuhaStart(c: Coordinates, date: Date, rounding: CalculationParameters["rounding"]): Date {
  const p = CalculationMethod.Other();
  p.fajrAngle = -DHUHA_SUN_ALTITUDE;
  p.ishaAngle = 18;
  p.rounding = rounding;
  p.adjustments.fajr = DHUHA_IHTIYATH_MIN;
  return new PrayerTimes(c, date, p).fajr;
}

export function computePrayerSchedule(
  date: Date,
  coords: Coords,
  settings: PrayerSettings,
): DailyPrayerSchedule {
  const c = new Coordinates(coords.latitude, coords.longitude);
  const params = buildParameters(settings);
  const pt = new PrayerTimes(c, date, params);
  const sunnah = new SunnahTimes(pt);
  return {
    date,
    imsak: new Date(pt.fajr.getTime() - 10 * 60000),
    fajr: pt.fajr,
    sunrise: pt.sunrise,
    dhuhaStart: dhuhaStart(c, date, params.rounding),
    dhuhr: pt.dhuhr,
    asr: pt.asr,
    maghrib: pt.maghrib,
    isha: pt.isha,
    middleOfNight: sunnah.middleOfTheNight,
    lastThirdOfNight: sunnah.lastThirdOfTheNight,
  };
}

export function qiblaDirection(coords: Coords): number {
  return Qibla(new Coordinates(coords.latitude, coords.longitude));
}

export type PrayerMoment = FardhuPrayer | "sunrise";

/** Waktu shalat fardhu yang sedang berjalan (atau null antara syuruq dan dzuhur). */
export function currentPrayer(schedule: DailyPrayerSchedule, now: Date): FardhuPrayer | null {
  const t = now.getTime();
  if (t >= schedule.isha.getTime()) return "isha";
  if (t >= schedule.maghrib.getTime()) return "maghrib";
  if (t >= schedule.asr.getTime()) return "asr";
  if (t >= schedule.dhuhr.getTime()) return "dhuhr";
  if (t >= schedule.sunrise.getTime()) return null;
  if (t >= schedule.fajr.getTime()) return "fajr";
  return "isha"; // dini hari sebelum Subuh masih waktu Isya (hari sebelumnya)
}

export function nextPrayer(
  schedule: DailyPrayerSchedule,
  now: Date,
): { prayer: FardhuPrayer; at: Date } | null {
  const order: FardhuPrayer[] = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
  for (const p of order) {
    if (schedule[p].getTime() > now.getTime()) return { prayer: p, at: schedule[p] };
  }
  return null; // setelah Isya: Subuh esok hari dihitung oleh pemanggil
}

/** Akhir waktu tiap shalat fardhu (dipakai untuk menentukan status default log). */
export function prayerWindowEnd(schedule: DailyPrayerSchedule, prayer: FardhuPrayer): Date {
  switch (prayer) {
    case "fajr":
      return schedule.sunrise;
    case "dhuhr":
      return schedule.asr;
    case "asr":
      return schedule.maghrib;
    case "maghrib":
      return schedule.isha;
    case "isha":
      // Batas waktu ikhtiyar Isya: tengah malam syar'i
      return schedule.middleOfNight;
  }
}
