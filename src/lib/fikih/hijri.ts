import { fromDateKey } from "../dates";
import type { DateKey } from "../types";

export interface HijriDate {
  day: number;
  month: number; // 1..12
  year: number;
}

export const HIJRI_MONTHS_ID = [
  "Muharram",
  "Safar",
  "Rabiul Awal",
  "Rabiul Akhir",
  "Jumadil Awal",
  "Jumadil Akhir",
  "Rajab",
  "Sya'ban",
  "Ramadhan",
  "Syawal",
  "Dzulqa'dah",
  "Dzulhijjah",
];

const formatter = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", {
  day: "numeric",
  month: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Konversi Masehi → Hijriah memakai kalender Umm al-Qura bawaan Intl (ICU),
 * tanpa dependensi eksternal, lalu menerapkan koreksi `offset` (-2..+2 hari)
 * agar pengguna dapat menyelaraskan dengan rukyat/ketetapan lokal.
 */
export function toHijri(date: Date | DateKey, offset = 0): HijriDate {
  const base = typeof date === "string" ? fromDateKey(date) : new Date(date);
  const clamped = Math.max(-2, Math.min(2, Math.trunc(offset)));
  // Gunakan tanggal lokal sebagai tanggal kalender (UTC tengah hari) agar tidak geser zona.
  const utcNoon = new Date(
    Date.UTC(base.getFullYear(), base.getMonth(), base.getDate() + clamped, 12),
  );
  const parts = formatter.formatToParts(utcNoon);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { day: get("day"), month: get("month"), year: get("year") };
}

export function hijriKey(h: HijriDate): string {
  return `${h.year}-${String(h.month).padStart(2, "0")}-${String(h.day).padStart(2, "0")}`;
}

export function formatHijri(h: HijriDate): string {
  return `${h.day} ${HIJRI_MONTHS_ID[h.month - 1]} ${h.year} H`;
}
