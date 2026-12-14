import { describe, expect, it } from "vitest";
import { buildBlocks, scheduleTasks } from "@/lib/productivity/anchor-blocks";
import type { AnchorBlock, PrayerAnchoredTask } from "@/lib/types";
import { jakartaSchedule } from "./helpers";

const task = (id: string, block: AnchorBlock, offset = 15, duration = 45): PrayerAnchoredTask => ({
  id,
  user_id: "u",
  title: id,
  task_date: "2026-12-15",
  anchor_block: block,
  offset_minutes: offset,
  duration_minutes: duration,
  is_completed: false,
  sync_version: 1,
});

describe("Prayer-anchored blocks", () => {
  const s = jakartaSchedule(2026, 12, 15);
  const blocks = buildBlocks(s);

  it("6 blok berurutan dan berjangkar pada waktu shalat", () => {
    expect(blocks.map((b) => b.block)).toEqual(["FAJR_SYURUQ", "DHUHA_DHUHR", "DHUHR_ASR", "ASR_MAGHRIB", "MAGHRIB_ISHA", "AFTER_ISHA"]);
    expect(blocks[2].start).toEqual(s.dhuhr);
    expect(blocks[2].end).toEqual(s.asr);
    for (const b of blocks) expect(b.end.getTime()).toBeGreaterThan(b.start.getTime());
  });

  it("tugas dimulai pada jangkar + offset", () => {
    const [st] = scheduleTasks([task("a", "DHUHR_ASR", 15, 60)], blocks);
    expect(st.start.getTime() - s.dhuhr.getTime()).toBe(15 * 60000);
    expect(st.end.getTime() - st.start.getTime()).toBe(60 * 60000);
    expect(st.overflowsBlock).toBe(false);
  });

  it("tugas dalam blok sama disusun berurutan tanpa tumpang tindih", () => {
    const res = scheduleTasks([task("a", "DHUHR_ASR", 15, 60), task("b", "DHUHR_ASR", 15, 30)], blocks);
    expect(res[1].start.getTime()).toBe(res[0].end.getTime());
  });

  it("overflow terdeteksi bila menabrak shalat berikutnya", () => {
    const [st] = scheduleTasks([task("a", "MAGHRIB_ISHA", 15, 120)], blocks);
    expect(st.overflowsBlock).toBe(true);
    expect(st.overflowMinutes).toBeGreaterThan(0);
  });

  it("bergeser otomatis ketika jadwal shalat berubah (Juni vs Desember)", () => {
    const june = buildBlocks(jakartaSchedule(2026, 6, 15));
    const [dec] = scheduleTasks([task("a", "MAGHRIB_ISHA")], blocks);
    const [jun] = scheduleTasks([task("a", "MAGHRIB_ISHA")], june);
    const minutesOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();
    expect(minutesOfDay(dec.start)).not.toBe(minutesOfDay(jun.start));
  });

  it("tugas terhapus diabaikan", () => {
    expect(scheduleTasks([{ ...task("a", "AFTER_ISHA"), deleted_at: "x" }], blocks)).toHaveLength(0);
  });
});
