/**
 * Kalkulator zakat mal. Asumsi (bukan fatwa, mengikuti praktik umum BAZNAS):
 * - Nisab emas 85 gram; nisab perak 595 gram.
 * - Tarif 2,5% untuk emas/perak, tabungan, saham/reksadana, perniagaan.
 * - Harta-harta tersebut digabung untuk mencapai nisab (pendapat yang
 *   menggabungkan nilai uang, emas, dan barang dagangan).
 * - Haul: 354 hari (satu tahun Hijriah) sejak harta mencapai nisab.
 * - Zakat penghasilan: nisab bulanan = nilai 85 g emas / 12, dibayar 2,5%
 *   saat diterima tanpa menunggu haul (pendapat kontemporer, mis. BAZNAS).
 */
import { addDays } from "../dates";
import type { DateKey } from "../types";

export const NISAB_GOLD_GRAMS = 85;
export const NISAB_SILVER_GRAMS = 595;
export const ZAKAT_RATE = 0.025;
export const HAUL_DAYS = 354;

export type ZakatAssetType = "EMAS_PERAK" | "TABUNGAN_DEPOSITO" | "SAHAM_REKSADANA" | "PERNIAGAAN" | "PENGHASILAN";

export const ASSET_LABELS: Record<ZakatAssetType, string> = {
  EMAS_PERAK: "Emas & perak",
  TABUNGAN_DEPOSITO: "Tabungan & deposito",
  SAHAM_REKSADANA: "Saham & reksadana",
  PERNIAGAAN: "Perniagaan",
  PENGHASILAN: "Penghasilan (per bulan)",
};

/** Isi terenkripsi tiap aset */
export interface ZakatAssetDetail {
  label?: string;
  /** nilai rupiah (tabungan, saham, perniagaan: aset lancar, penghasilan: per bulan) */
  amount?: number;
  /** khusus EMAS_PERAK: gram emas & perak */
  gold_grams?: number;
  silver_grams?: number;
  /** khusus PERNIAGAAN: utang jatuh tempo yang mengurangi */
  liabilities?: number;
}

export interface Prices {
  gold_per_gram: number;
  silver_per_gram?: number;
}

export function assetValue(type: ZakatAssetType, d: ZakatAssetDetail, prices: Prices): number {
  const amt = Math.max(0, d.amount ?? 0);
  switch (type) {
    case "EMAS_PERAK":
      return Math.max(0, d.gold_grams ?? 0) * prices.gold_per_gram + Math.max(0, d.silver_grams ?? 0) * (prices.silver_per_gram ?? 0);
    case "PERNIAGAAN":
      return Math.max(0, amt - Math.max(0, d.liabilities ?? 0));
    default:
      return amt;
  }
}

export function nisabValue(prices: Prices): number {
  return NISAB_GOLD_GRAMS * prices.gold_per_gram;
}

export interface ZakatSummary {
  nisab: number;
  /** total harta yang terkena haul (tanpa penghasilan) */
  wealthTotal: number;
  reachesNisab: boolean;
  zakatMal: number;
  income: { monthly: number; nisabMonthly: number; due: boolean; zakat: number };
}

export function summarize(
  assets: { type: ZakatAssetType; detail: ZakatAssetDetail }[],
  prices: Prices,
): ZakatSummary {
  if (!(prices.gold_per_gram > 0)) throw new Error("Harga emas per gram wajib diisi");
  const nisab = nisabValue(prices);
  let wealthTotal = 0;
  let monthly = 0;
  for (const a of assets) {
    const v = assetValue(a.type, a.detail, prices);
    if (a.type === "PENGHASILAN") monthly += v;
    else wealthTotal += v;
  }
  const reachesNisab = wealthTotal >= nisab;
  const nisabMonthly = nisab / 12;
  const incomeDue = monthly >= nisabMonthly;
  return {
    nisab,
    wealthTotal,
    reachesNisab,
    zakatMal: reachesNisab ? Math.round(wealthTotal * ZAKAT_RATE) : 0,
    income: { monthly, nisabMonthly, due: incomeDue, zakat: incomeDue ? Math.round(monthly * ZAKAT_RATE) : 0 },
  };
}

export function haulDueDate(nisabReached: DateKey): DateKey {
  return addDays(nisabReached, HAUL_DAYS);
}

/** Sisa hari menuju haul (negatif = sudah lewat jatuh tempo). */
export function daysUntil(target: DateKey, today: DateKey): number {
  const [a, b] = [target, today].map((k) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)));
  return Math.round((a - b) / 86_400_000);
}

export function formatRupiah(n: number): string {
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n);
}
