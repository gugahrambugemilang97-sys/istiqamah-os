/**
 * Tasbih digital: logika murni (reducer) agar mudah diuji dan dipakai ulang.
 * Mode "dzikir setelah shalat" berjalan otomatis 33 → 33 → 34 (total 100).
 */

export interface DhikrPreset {
  code: string;
  arabic: string;
  latin: string;
  meaning: string;
  target: number;
}

export const DHIKR_PRESETS: DhikrPreset[] = [
  { code: "TASBIH", arabic: "سُبْحَانَ اللّٰهِ", latin: "Subhanallah", meaning: "Maha Suci Allah", target: 33 },
  { code: "TAHMID", arabic: "اَلْحَمْدُ لِلّٰهِ", latin: "Alhamdulillah", meaning: "Segala puji bagi Allah", target: 33 },
  { code: "TAKBIR", arabic: "اَللّٰهُ أَكْبَرُ", latin: "Allahu Akbar", meaning: "Allah Maha Besar", target: 34 },
  { code: "ISTIGHFAR", arabic: "أَسْتَغْفِرُ اللّٰهَ", latin: "Astaghfirullah", meaning: "Aku memohon ampun kepada Allah", target: 100 },
  { code: "TAHLIL", arabic: "لَا إِلٰهَ إِلَّا اللّٰهُ", latin: "La ilaha illallah", meaning: "Tiada tuhan selain Allah", target: 100 },
  { code: "SHALAWAT", arabic: "اَللّٰهُمَّ صَلِّ عَلٰى مُحَمَّدٍ", latin: "Allahumma shalli 'ala Muhammad", meaning: "Ya Allah, limpahkan shalawat kepada Muhammad", target: 100 },
];

export const AFTER_PRAYER_SEQUENCE = ["TASBIH", "TAHMID", "TAKBIR"];

export interface TasbihState {
  presetCode: string;
  count: number;
  target: number;
  /** total ketukan sesi ini lintas preset */
  total: number;
  /** urutan otomatis setelah shalat aktif? */
  sequence: string[] | null;
  completed: string[];
}

export type TasbihAction =
  | { type: "TAP" }
  | { type: "UNDO" }
  | { type: "RESET" }
  | { type: "SELECT"; code: string }
  | { type: "START_SEQUENCE" }
  | { type: "SET_TARGET"; target: number };

export type TasbihEvent = "TICK" | "TARGET_REACHED" | "SEQUENCE_DONE";

export function presetOf(code: string): DhikrPreset {
  return DHIKR_PRESETS.find((p) => p.code === code) ?? DHIKR_PRESETS[0];
}

export function initialTasbih(code = "TASBIH"): TasbihState {
  return { presetCode: code, count: 0, target: presetOf(code).target, total: 0, sequence: null, completed: [] };
}

/** Reducer murni. Mengembalikan state baru beserta event untuk efek samping (haptic, log). */
export function tasbihReducer(s: TasbihState, a: TasbihAction): { state: TasbihState; event?: TasbihEvent } {
  switch (a.type) {
    case "TAP": {
      const count = s.count + 1;
      const total = s.total + 1;
      if (count < s.target) return { state: { ...s, count, total }, event: "TICK" };
      const completed = [...s.completed, s.presetCode];
      if (s.sequence) {
        const idx = s.sequence.indexOf(s.presetCode);
        const nextCode = s.sequence[idx + 1];
        if (nextCode) {
          return {
            state: { ...s, presetCode: nextCode, count: 0, target: presetOf(nextCode).target, total, completed },
            event: "TARGET_REACHED",
          };
        }
        return { state: { ...s, count, total, completed, sequence: null }, event: "SEQUENCE_DONE" };
      }
      // Di luar urutan: hitungan boleh terus berlanjut melewati target
      return { state: { ...s, count, total, completed: count === s.target ? completed : s.completed }, event: count === s.target ? "TARGET_REACHED" : "TICK" };
    }
    case "UNDO":
      return { state: { ...s, count: Math.max(0, s.count - 1), total: Math.max(0, s.total - (s.count > 0 ? 1 : 0)) } };
    case "RESET":
      return { state: { ...s, count: 0 } };
    case "SELECT":
      return { state: { ...s, presetCode: a.code, count: 0, target: presetOf(a.code).target, sequence: null } };
    case "START_SEQUENCE":
      return { state: { ...s, presetCode: AFTER_PRAYER_SEQUENCE[0], count: 0, target: presetOf(AFTER_PRAYER_SEQUENCE[0]).target, sequence: AFTER_PRAYER_SEQUENCE, completed: [] } };
    case "SET_TARGET":
      return { state: { ...s, target: Math.max(1, Math.min(10_000, Math.trunc(a.target))) } };
  }
}
