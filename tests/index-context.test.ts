import { describe, expect, it } from "vitest";
import { computeIstiqamahIndex } from "@/lib/fikih/istiqamah-index";
import { resolveContext } from "@/lib/fikih/context-engine";
import { defaultStatusForTap } from "@/lib/fikih/ibadah-status";
import { DEFAULT_HABITS } from "@/lib/habits/seed";
import { lastNDays } from "@/lib/dates";
import type { ExecutionStatus, HabitDefinition, IbadahLog } from "@/lib/types";
import { at, jakartaSchedule } from "./helpers";

const fardhu = DEFAULT_HABITS.filter((h) => h.category === "FARDHU");
const dhuha = { ...DEFAULT_HABITS.find((h) => h.code === "DHUHA")!, is_active: true }; // dijadikan target oleh pengguna
const dzikir = DEFAULT_HABITS.find((h) => h.code === "DZIKIR_PAGI")!;

let n = 0;
const log = (habit: HabitDefinition, date: string, status: ExecutionStatus): IbadahLog => ({
  id: `l${n++}`,
  user_id: "u",
  family_profile_id: "",
  habit_id: habit.id,
  log_date: date,
  hijri_date: "",
  execution_status: status,
  idempotency_key: `k${n}`,
  sync_version: 1,
});

const TODAY = "2026-12-14";
const days = lastNDays(TODAY, 30);

describe("Indeks Istiqamah", () => {
  it("100% bila semua fardhu tertunaikan 30 hari", () => {
    const logs = days.flatMap((d) => fardhu.map((h) => log(h, d, "AWAL_WAKTU")));
    const r = computeIstiqamahIndex({ habits: fardhu, logs, today: TODAY });
    expect(r.percent).toBe(100);
    expect(r.target).toBe(30 * 5 * 10);
  });

  it("satu hari terlewat tidak mereset ke nol (compassionate)", () => {
    const logs = days.filter((d) => d !== "2026-12-10").flatMap((d) => fardhu.map((h) => log(h, d, "MUNFARID")));
    const r = computeIstiqamahIndex({ habits: fardhu, logs, today: TODAY });
    expect(r.percent).toBeCloseTo((29 / 30) * 100, 1);
  });

  it("hari udzur dikeluarkan dari pembagi sehingga indeks tetap 100%", () => {
    const udzurDays = days.slice(5, 12);
    const logs = days.filter((d) => !udzurDays.includes(d)).flatMap((d) => fardhu.map((h) => log(h, d, "AWAL_WAKTU")));
    const r = computeIstiqamahIndex({
      habits: fardhu,
      logs,
      today: TODAY,
      udzurRanges: [{ start: udzurDays[0], end: udzurDays[udzurDays.length - 1] }],
    });
    expect(r.percent).toBe(100);
    expect(r.excludedUdzur).toBe(7 * 5 * 10);
    expect(r.target).toBe(23 * 5 * 10);
  });

  it("log berstatus UDZUR_EXEMPT dikeluarkan dari pembagi", () => {
    const logs = days.flatMap((d, i) => fardhu.map((h) => log(h, d, i < 3 ? "UDZUR_EXEMPT" : "JAMAAH_MASJID")));
    const r = computeIstiqamahIndex({ habits: fardhu, logs, today: TODAY });
    expect(r.percent).toBe(100);
    expect(r.excludedUdzur).toBe(3 * 50);
  });

  it("amalan non-exempt (dzikir) tetap dihitung saat haid", () => {
    const r = computeIstiqamahIndex({
      habits: [...fardhu, dzikir],
      logs: days.map((d) => log(dzikir, d, "MUNFARID")),
      today: TODAY,
      udzurRanges: [{ start: days[0], end: null }],
    });
    expect(r.percent).toBe(100);
    expect(r.target).toBe(29 * 3 + 3); // hari ini juga tercatat
  });

  it("safar: sunnah yang ditinggalkan tidak mengurangi indeks, fardhu tetap dihitung", () => {
    const safarDays = days.slice(20, 25);
    const logs = days.flatMap((d) => [
      ...fardhu.map((h) => log(h, d, safarDays.includes(d) ? "JAMAK_QASHAR" : "AWAL_WAKTU")),
      ...(safarDays.includes(d) ? [] : [log(dhuha, d, "MUNFARID")]),
    ]);
    const r = computeIstiqamahIndex({
      habits: [...fardhu, dhuha],
      logs,
      today: TODAY,
      safarRanges: [{ start: safarDays[0], end: safarDays[4] }],
    });
    expect(r.percent).toBe(100);
    expect(r.excludedSafar).toBe(5 * dhuha.weight_score);
  });

  it("qadha bernilai setengah, missed nol", () => {
    const r = computeIstiqamahIndex({
      habits: [fardhu[0]],
      logs: [log(fardhu[0], "2026-12-12", "QADHA"), log(fardhu[0], "2026-12-13", "MISSED")],
      today: TODAY,
      windowDays: 3,
    });
    // 12: 5, 13: 0, 14 (hari ini, belum dicatat) tidak dihitung
    expect(r.earned).toBe(5);
    expect(r.target).toBe(20);
    expect(r.percent).toBe(25);
  });

  it("null bila belum ada target", () => {
    expect(computeIstiqamahIndex({ habits: [], logs: [], today: TODAY }).percent).toBeNull();
  });
});

describe("Mesin konteks fikih", () => {
  const thu = jakartaSchedule(2026, 12, 17); // Kamis
  const fri = jakartaSchedule(2026, 12, 18); // Jumat

  it("udzur menyembunyikan fardhu & tilawah mushaf, menampilkan amal pengganti", () => {
    const c = resolveContext({ now: at(2026, 12, 15, 9), schedule: jakartaSchedule(2026, 12, 15), udzurActive: true, safarActive: true });
    expect(c.mode).toBe("UDZUR");
    expect(c.showFardhuCards).toBe(false);
    expect(c.showMushafTilawah).toBe(false);
    expect(c.substituteAmal.map((s) => s.code)).toEqual(expect.arrayContaining(["DZIKIR", "ISTIGHFAR", "SEDEKAH", "KAJIAN"]));
  });

  it("safar menampilkan pintasan jamak/qashar & melonggarkan sunnah", () => {
    const c = resolveContext({ now: at(2026, 12, 15, 13), schedule: jakartaSchedule(2026, 12, 15), udzurActive: false, safarActive: true });
    expect(c.mode).toBe("SAFAR");
    expect(c.showSafarShortcuts).toBe(true);
    expect(c.relaxSunnahTargets).toBe(true);
    expect(c.showFardhuCards).toBe(true);
  });

  it("Kamis siang belum Al-Kahfi; Kamis setelah Maghrib sudah", () => {
    const noon = resolveContext({ now: at(2026, 12, 17, 13), schedule: thu, udzurActive: false, safarActive: false });
    expect(noon.momentum.map((m) => m.code)).not.toContain("AL_KAHFI");
    const eve = resolveContext({ now: at(2026, 12, 17, 19), schedule: thu, udzurActive: false, safarActive: false });
    expect(eve.momentum.map((m) => m.code)).toContain("AL_KAHFI");
  });

  it("Jumat sebelum Maghrib Al-Kahfi + sedekah Jumat; setelah Maghrib berakhir", () => {
    const fr = resolveContext({ now: at(2026, 12, 18, 10), schedule: fri, udzurActive: false, safarActive: false });
    expect(fr.momentum.map((m) => m.code)).toEqual(expect.arrayContaining(["AL_KAHFI", "SEDEKAH_JUMAT", "SEDEKAH_SUBUH"]));
    const after = resolveContext({ now: at(2026, 12, 18, 18, 30), schedule: fri, udzurActive: false, safarActive: false });
    expect(after.momentum.map((m) => m.code)).not.toContain("AL_KAHFI");
  });

  it("dark mode otomatis Maghrib → Subuh", () => {
    const s = jakartaSchedule(2026, 12, 15);
    expect(resolveContext({ now: at(2026, 12, 15, 19), schedule: s, udzurActive: false, safarActive: false }).isNightTheme).toBe(true);
    expect(resolveContext({ now: at(2026, 12, 15, 3), schedule: s, udzurActive: false, safarActive: false }).isNightTheme).toBe(true);
    expect(resolveContext({ now: at(2026, 12, 15, 10), schedule: s, udzurActive: false, safarActive: false }).isNightTheme).toBe(false);
    expect(resolveContext({ now: at(2026, 12, 15, 19), schedule: s, udzurActive: false, safarActive: false, autoDarkMode: false }).isNightTheme).toBe(false);
  });

  it("pengingat niat puasa Kamis muncul Rabu malam", () => {
    const c = resolveContext({ now: at(2026, 12, 16, 20), schedule: jakartaSchedule(2026, 12, 16), udzurActive: false, safarActive: false });
    expect(c.momentum.find((m) => m.code === "PUASA_ESOK")?.title).toContain("Kamis");
  });
});

describe("status default ketukan cepat", () => {
  const s = jakartaSchedule(2026, 12, 15);
  it("sebelum masuk waktu ditolak", () => {
    expect(defaultStatusForTap("asr", s, new Date(s.asr.getTime() - 60000))).toEqual({ ok: false, reason: "BELUM_MASUK_WAKTU" });
  });
  it("≤30 menit sejak adzan = AWAL_WAKTU, setelahnya MUNFARID (bukan QADHA)", () => {
    expect(defaultStatusForTap("asr", s, new Date(s.asr.getTime() + 10 * 60000))).toEqual({ ok: true, status: "AWAL_WAKTU" });
    expect(defaultStatusForTap("asr", s, new Date(s.asr.getTime() + 60 * 60000))).toEqual({ ok: true, status: "MUNFARID" });
    expect(defaultStatusForTap("fajr", s, new Date(s.dhuhr.getTime()))).toEqual({ ok: true, status: "MUNFARID" });
  });
  it("saat safar default JAMAK_QASHAR kecuali Subuh", () => {
    expect(defaultStatusForTap("dhuhr", s, new Date(s.dhuhr.getTime() + 5 * 60000), { safarActive: true })).toEqual({ ok: true, status: "JAMAK_QASHAR" });
    expect(defaultStatusForTap("fajr", s, new Date(s.fajr.getTime() + 5 * 60000), { safarActive: true })).toEqual({ ok: true, status: "AWAL_WAKTU" });
  });
});

describe("Indeks untuk pengguna baru", () => {
  it("hari sebelum log pertama tidak dihitung", () => {
    const r = computeIstiqamahIndex({
      habits: fardhu,
      logs: [log(fardhu[0], TODAY, "AWAL_WAKTU")],
      today: TODAY,
      trackingStart: TODAY,
    });
    expect(r.percent).toBe(100);
    expect(r.target).toBe(10);
  });
  it("habit opsional bawaan tidak masuk pembagi", () => {
    expect(DEFAULT_HABITS.filter((h) => h.is_active).map((h) => h.code)).toEqual([
      "FARDHU_FAJR", "FARDHU_DHUHR", "FARDHU_ASR", "FARDHU_MAGHRIB", "FARDHU_ISHA", "DZIKIR_PAGI", "DZIKIR_PETANG",
    ]);
  });
});
