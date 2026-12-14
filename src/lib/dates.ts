import type { DateKey } from "./types";

const pad = (n: number) => String(n).padStart(2, "0");

/** Kunci tanggal berdasarkan zona waktu lokal perangkat. */
export function toDateKey(d: Date): DateKey {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Parse YYYY-MM-DD sebagai tengah hari lokal (aman dari pergeseran DST/zona). */
export function fromDateKey(key: DateKey): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function addDays(key: DateKey, days: number): DateKey {
  const d = fromDateKey(key);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

/** Daftar tanggal mundur `n` hari termasuk `endKey`, urut lama → baru. */
export function lastNDays(endKey: DateKey, n: number): DateKey[] {
  return Array.from({ length: n }, (_, i) => addDays(endKey, i - (n - 1)));
}

export function minutesBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 60000);
}

export function formatTime(d: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone,
  }).format(d);
}
