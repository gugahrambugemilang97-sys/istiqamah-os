import type { AnchorBlock, PrayerAnchoredTask } from "../types";
import type { DailyPrayerSchedule } from "../fikih/prayer-times";

export interface BlockWindow {
  block: AnchorBlock;
  label: string;
  /** Shalat yang menjadi jangkar awal blok (immutable anchor) */
  anchorLabel: string;
  start: Date;
  end: Date;
}

export const BLOCK_LABELS: Record<AnchorBlock, { label: string; anchor: string }> = {
  FAJR_SYURUQ: { label: "Subuh → Syuruq", anchor: "Subuh" },
  DHUHA_DHUHR: { label: "Dhuha → Dzuhur", anchor: "Dhuha" },
  DHUHR_ASR: { label: "Dzuhur → Ashar", anchor: "Dzuhur" },
  ASR_MAGHRIB: { label: "Ashar → Maghrib", anchor: "Ashar" },
  MAGHRIB_ISHA: { label: "Maghrib → Isya", anchor: "Maghrib" },
  AFTER_ISHA: { label: "Setelah Isya", anchor: "Isya" },
};

/** Membangun 6 blok waktu harian dari jadwal shalat. Bergeser otomatis tiap hari. */
export function buildBlocks(s: DailyPrayerSchedule): BlockWindow[] {
  const mk = (block: AnchorBlock, start: Date, end: Date): BlockWindow => ({
    block,
    label: BLOCK_LABELS[block].label,
    anchorLabel: BLOCK_LABELS[block].anchor,
    start,
    end,
  });
  return [
    mk("FAJR_SYURUQ", s.fajr, s.sunrise),
    mk("DHUHA_DHUHR", s.dhuhaStart, s.dhuhr),
    mk("DHUHR_ASR", s.dhuhr, s.asr),
    mk("ASR_MAGHRIB", s.asr, s.maghrib),
    mk("MAGHRIB_ISHA", s.maghrib, s.isha),
    // Batas akhir: tengah malam syar'i (dianjurkan tidak begadang setelah Isya)
    mk("AFTER_ISHA", s.isha, s.middleOfNight),
  ];
}

export interface ScheduledTask {
  task: PrayerAnchoredTask;
  start: Date;
  end: Date;
  /** Tugas melewati batas blok berikutnya (akan bertabrakan dengan waktu shalat) */
  overflowsBlock: boolean;
  overflowMinutes: number;
}

/**
 * Menjadwalkan tugas secara relatif terhadap jangkar shalat:
 * start = awal blok + offset_minutes (default 15 menit untuk menunaikan shalat),
 * end = start + duration_minutes. Tugas dalam blok yang sama disusun berurutan
 * bila saling tumpang tindih, sehingga jadwal selalu mengikuti jadwal shalat hari itu.
 */
export function scheduleTasks(tasks: PrayerAnchoredTask[], blocks: BlockWindow[]): ScheduledTask[] {
  const byBlock = new Map(blocks.map((b) => [b.block, b]));
  const cursor = new Map<AnchorBlock, number>();
  const out: ScheduledTask[] = [];
  const sorted = [...tasks]
    .filter((t) => !t.deleted_at)
    .sort((a, b) => a.offset_minutes - b.offset_minutes);
  for (const task of sorted) {
    const block = byBlock.get(task.anchor_block);
    if (!block) continue;
    const desired = block.start.getTime() + task.offset_minutes * 60000;
    const startMs = Math.max(desired, cursor.get(task.anchor_block) ?? 0);
    const endMs = startMs + task.duration_minutes * 60000;
    cursor.set(task.anchor_block, endMs);
    const overflowMinutes = Math.max(0, Math.round((endMs - block.end.getTime()) / 60000));
    out.push({
      task,
      start: new Date(startMs),
      end: new Date(endMs),
      overflowsBlock: overflowMinutes > 0,
      overflowMinutes,
    });
  }
  const order = blocks.map((b) => b.block);
  return out.sort(
    (a, b) =>
      order.indexOf(a.task.anchor_block) - order.indexOf(b.task.anchor_block) ||
      a.start.getTime() - b.start.getTime(),
  );
}

/** Kapasitas fokus (menit) tiap blok setelah dikurangi buffer shalat. */
export function blockCapacityMinutes(block: BlockWindow, prayerBufferMin = 15): number {
  return Math.max(0, Math.round((block.end.getTime() - block.start.getTime()) / 60000) - prayerBufferMin);
}
