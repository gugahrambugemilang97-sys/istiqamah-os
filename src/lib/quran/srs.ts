/**
 * Penjadwal muraja'ah berbasis SM-2 (memakai kolom skema: ease_factor,
 * interval_days, repetitions). Nilai kelancaran diterjemahkan ke level
 * BARU / RAGU / MUTQIN. Rencana: migrasi ke FSRS penuh tanpa mengubah kolom.
 */

export type MasteryLevel = "BARU" | "RAGU" | "MUTQIN";

/** Penilaian setelah setoran/muraja'ah */
export type ReviewGrade = "LUPA" | "RAGU" | "LANCAR" | "MUTQIN";

export const GRADE_LABELS: Record<ReviewGrade, string> = {
  LUPA: "Lupa / banyak salah",
  RAGU: "Ragu, tersendat",
  LANCAR: "Lancar",
  MUTQIN: "Mutqin, sangat lancar",
};

const QUALITY: Record<ReviewGrade, number> = { LUPA: 1, RAGU: 3, LANCAR: 4, MUTQIN: 5 };

export interface SrsFields {
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  mastery_level: MasteryLevel;
  last_reviewed_at?: string | null;
  next_review_at: string;
}

export const MIN_EASE = 1.3;
/** Batas interval MUTQIN (hari) */
export const MUTQIN_INTERVAL = 21;

export function newCardFields(now: Date): SrsFields {
  return { ease_factor: 2.5, interval_days: 1, repetitions: 0, mastery_level: "BARU", last_reviewed_at: null, next_review_at: now.toISOString() };
}

export function review(card: SrsFields, grade: ReviewGrade, now: Date): SrsFields {
  const q = QUALITY[grade];
  let { ease_factor, interval_days, repetitions } = card;
  if (q < 3) {
    // Lupa: ulang dari awal besok, tanpa "menghukum" berlebihan (EF turun sedikit)
    repetitions = 0;
    interval_days = 1;
  } else {
    repetitions += 1;
    if (repetitions === 1) interval_days = 1;
    else if (repetitions === 2) interval_days = q === 3 ? 3 : 6;
    else interval_days = Math.round(interval_days * ease_factor * (q === 3 ? 0.6 : 1));
    interval_days = Math.max(1, interval_days);
  }
  ease_factor = Math.max(MIN_EASE, Math.round((ease_factor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))) * 100) / 100);
  const next = new Date(now.getTime() + interval_days * 86_400_000);
  // RAGU: penilaian terakhir tersendat/lupa. MUTQIN: interval ≥ 21 hari.
  // BARU: masih fase pemantapan hafalan baru.
  const mastery_level: MasteryLevel = q <= 3 ? "RAGU" : interval_days >= MUTQIN_INTERVAL ? "MUTQIN" : "BARU";
  return { ease_factor, interval_days, repetitions, mastery_level, last_reviewed_at: now.toISOString(), next_review_at: next.toISOString() };
}

export function isDue(card: Pick<SrsFields, "next_review_at">, now: Date): boolean {
  return new Date(card.next_review_at).getTime() <= now.getTime();
}
