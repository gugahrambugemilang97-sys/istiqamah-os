import { fromDateKey } from "../dates";
import type { DateKey } from "../types";
import { toHijri } from "./hijri";

export type FastingDayKind =
  | "HARAM"
  | "RAMADHAN"
  | "ARAFAH"
  | "ASYURA"
  | "TASUA"
  | "AYYAMUL_BIDH"
  | "SENIN_KAMIS";

export interface FastingInfo {
  kind: FastingDayKind;
  label: string;
}

/**
 * Status puasa untuk satu tanggal. Hari haram berpuasa (Idul Fitri, Idul Adha,
 * hari Tasyrik 11–13 Dzulhijjah) menimpa semua anjuran lain.
 * Catatan: 13 Dzulhijjah adalah hari Tasyrik, sehingga Ayyamul Bidh bulan itu
 * hanya 14–15.
 */
export function fastingInfo(dateKey: DateKey, hijriOffset = 0): FastingInfo[] {
  const h = toHijri(dateKey, hijriOffset);
  const weekday = fromDateKey(dateKey).getDay(); // 0 = Ahad
  if (h.month === 10 && h.day === 1) return [{ kind: "HARAM", label: "Idul Fitri: haram berpuasa" }];
  if (h.month === 12 && h.day === 10) return [{ kind: "HARAM", label: "Idul Adha: haram berpuasa" }];
  if (h.month === 12 && h.day >= 11 && h.day <= 13)
    return [{ kind: "HARAM", label: "Hari Tasyrik: haram berpuasa" }];

  const out: FastingInfo[] = [];
  if (h.month === 9) out.push({ kind: "RAMADHAN", label: "Puasa Ramadhan (wajib)" });
  if (h.month === 12 && h.day === 9) out.push({ kind: "ARAFAH", label: "Puasa Arafah" });
  if (h.month === 1 && h.day === 9) out.push({ kind: "TASUA", label: "Puasa Tasu'a" });
  if (h.month === 1 && h.day === 10) out.push({ kind: "ASYURA", label: "Puasa Asyura" });
  if (h.month !== 9 && h.day >= 13 && h.day <= 15)
    out.push({ kind: "AYYAMUL_BIDH", label: "Puasa Ayyamul Bidh" });
  if (h.month !== 9 && (weekday === 1 || weekday === 4))
    out.push({ kind: "SENIN_KAMIS", label: weekday === 1 ? "Puasa Senin" : "Puasa Kamis" });
  return out;
}
