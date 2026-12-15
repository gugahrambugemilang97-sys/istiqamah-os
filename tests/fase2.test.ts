import { beforeEach, describe, expect, it } from "vitest";
import { initialTasbih, tasbihReducer, type TasbihAction, type TasbihState } from "@/lib/ibadah/tasbih";
import { AYAH_COUNTS, SURAH_NAMES, validateRange } from "@/lib/quran/surahs";
import { mutasyabihatFor, MUTASYABIHAT } from "@/lib/quran/mutasyabihat";
import { isDue, newCardFields, review } from "@/lib/quran/srs";
import { daysUntil, haulDueDate, NISAB_GOLD_GRAMS, summarize } from "@/lib/zakat/calc";
import { IstiqamahDB, getDb, setDb } from "@/lib/db/schema";
import { createVault, keyring } from "@/lib/crypto/e2ee";
import { ensureSeedHabits, DEFAULT_HABITS } from "@/lib/habits/seed";
import {
  addTahfidzCard,
  convertJournalToHabit,
  markZakatPaid,
  readJournal,
  readZakatAsset,
  reviewTahfidzCard,
  saveJournal,
  saveZakatAsset,
  setHabitActive,
} from "@/lib/db/repo-fase2";

const run = (s: TasbihState, ...actions: TasbihAction[]) => {
  const events: (string | undefined)[] = [];
  for (const a of actions) {
    const r = tasbihReducer(s, a);
    s = r.state;
    events.push(r.event);
  }
  return { s, events };
};
const taps = (n: number): TasbihAction[] => Array.from({ length: n }, () => ({ type: "TAP" }));

describe("Tasbih digital", () => {
  it("menghitung dan memicu TARGET_REACHED tepat di target", () => {
    const { s, events } = run(initialTasbih("TASBIH"), ...taps(33));
    expect(s.count).toBe(33);
    expect(events.at(-1)).toBe("TARGET_REACHED");
    expect(events.slice(0, -1).every((e) => e === "TICK")).toBe(true);
  });

  it("dzikir setelah shalat berpindah otomatis 33 → 33 → 34", () => {
    const { s, events } = run(initialTasbih(), { type: "START_SEQUENCE" }, ...taps(100));
    expect(s.completed).toEqual(["TASBIH", "TAHMID", "TAKBIR"]);
    expect(s.total).toBe(100);
    expect(events.at(-1)).toBe("SEQUENCE_DONE");
    expect(events.filter((e) => e === "TARGET_REACHED")).toHaveLength(2);
  });

  it("undo tidak pernah negatif, reset hanya mengnolkan hitungan", () => {
    const { s } = run(initialTasbih(), { type: "UNDO" }, ...taps(3), { type: "UNDO" }, { type: "RESET" });
    expect(s.count).toBe(0);
    expect(s.total).toBe(2);
  });

  it("target kustom dibatasi 1–10.000", () => {
    expect(run(initialTasbih(), { type: "SET_TARGET", target: 0 }).s.target).toBe(1);
    expect(run(initialTasbih(), { type: "SET_TARGET", target: 99999 }).s.target).toBe(10000);
  });
});

describe("Data Al-Qur'an", () => {
  it("114 surah dengan total 6.236 ayat", () => {
    expect(SURAH_NAMES).toHaveLength(114);
    expect(AYAH_COUNTS).toHaveLength(114);
    expect(AYAH_COUNTS.reduce((a, b) => a + b, 0)).toBe(6236);
  });

  it("validasi rentang ayat", () => {
    expect(validateRange(1, 1, 7)).toBeNull();
    expect(validateRange(1, 1, 8)).toContain("7 ayat");
    expect(validateRange(115, 1, 1)).not.toBeNull();
    expect(validateRange(2, 10, 5)).not.toBeNull();
  });

  it("semua rujukan mutasyabihat menunjuk ayat yang ada", () => {
    for (const g of MUTASYABIHAT) for (const r of g.refs) expect(validateRange(r.surah, r.ayah, r.ayah)).toBeNull();
  });

  it("peringatan mutasyabihat untuk Al-Baqarah 40–50 menyebut 2:123, 7:141, 14:6", () => {
    const hits = mutasyabihatFor(2, 40, 50);
    const others = hits.flatMap((h) => h.others).map((r) => `${r.surah}:${r.ayah}`);
    expect(others).toEqual(expect.arrayContaining(["2:123", "7:141", "14:6"]));
    expect(mutasyabihatFor(112, 1, 4)).toHaveLength(0);
  });
});

describe("Tahfidz SRS", () => {
  const t0 = new Date("2026-12-15T05:00:00+07:00");

  it("kartu baru langsung jatuh tempo", () => {
    expect(isDue(newCardFields(t0), t0)).toBe(true);
  });

  it("lancar berulang memperpanjang interval hingga MUTQIN", () => {
    let c = newCardFields(t0);
    const intervals: number[] = [];
    let t = t0;
    for (let i = 0; i < 5; i++) {
      c = review(c, "LANCAR", t);
      intervals.push(c.interval_days);
      t = new Date(c.next_review_at);
    }
    expect(intervals.slice(0, 3)).toEqual([1, 6, 15]);
    for (let i = 1; i < intervals.length; i++) expect(intervals[i]).toBeGreaterThan(intervals[i - 1]);
    expect(c.mastery_level).toBe("MUTQIN");
  });

  it("lupa mengulang besok dan menandai RAGU, EF tidak di bawah 1,3", () => {
    let c = newCardFields(t0);
    for (let i = 0; i < 10; i++) c = review(c, "LUPA", t0);
    expect(c.interval_days).toBe(1);
    expect(c.repetitions).toBe(0);
    expect(c.mastery_level).toBe("RAGU");
    expect(c.ease_factor).toBeGreaterThanOrEqual(1.3);
  });

  it("ragu memberi interval lebih pendek daripada lancar", () => {
    const base = review(review(newCardFields(t0), "LANCAR", t0), "LANCAR", t0);
    expect(review(base, "RAGU", t0).interval_days).toBeLessThan(review(base, "LANCAR", t0).interval_days);
  });
});

describe("Zakat mal", () => {
  const prices = { gold_per_gram: 1_500_000 };
  it("di bawah nisab tidak wajib", () => {
    const s = summarize([{ type: "TABUNGAN_DEPOSITO", detail: { amount: 100_000_000 } }], prices);
    expect(s.nisab).toBe(NISAB_GOLD_GRAMS * 1_500_000);
    expect(s.reachesNisab).toBe(false);
    expect(s.zakatMal).toBe(0);
  });

  it("harta digabung; perniagaan dikurangi utang; 2,5%", () => {
    const s = summarize(
      [
        { type: "TABUNGAN_DEPOSITO", detail: { amount: 60_000_000 } },
        { type: "EMAS_PERAK", detail: { gold_grams: 20 } },
        { type: "PERNIAGAAN", detail: { amount: 50_000_000, liabilities: 10_000_000 } },
        { type: "SAHAM_REKSADANA", detail: { amount: 10_000_000 } },
      ],
      prices,
    );
    expect(s.wealthTotal).toBe(60e6 + 30e6 + 40e6 + 10e6);
    expect(s.reachesNisab).toBe(true);
    expect(s.zakatMal).toBe(3_500_000);
  });

  it("penghasilan dihitung terpisah dengan nisab bulanan", () => {
    const s = summarize([{ type: "PENGHASILAN", detail: { amount: 12_000_000 } }], prices);
    expect(s.income.nisabMonthly).toBeCloseTo(10_625_000);
    expect(s.income.due).toBe(true);
    expect(s.income.zakat).toBe(300_000);
    expect(s.wealthTotal).toBe(0);
  });

  it("harga emas wajib diisi", () => {
    expect(() => summarize([], { gold_per_gram: 0 })).toThrow();
  });

  it("haul 354 hari dan hitung mundur", () => {
    expect(haulDueDate("2026-01-01")).toBe("2026-12-21");
    expect(daysUntil("2026-12-21", "2026-12-15")).toBe(6);
    expect(daysUntil("2026-12-10", "2026-12-15")).toBe(-5);
  });
});

describe("Repo Fase 2 (Dexie + E2EE)", () => {
  beforeEach(async () => {
    setDb(new IstiqamahDB(`f2-${Math.random()}`));
    await ensureSeedHabits();
    keyring.lock();
  });

  it("kartu tahfidz menyimpan rujukan mutasyabihat & muraja'ah memperbarui jadwal", async () => {
    await expect(addTahfidzCard(1, 1, 9)).rejects.toThrow();
    const c = await addTahfidzCard(55, 1, 20, new Date("2026-12-15T00:00:00Z"));
    expect(c.mutasyabihat_refs.length).toBeGreaterThan(0);
    const r = await reviewTahfidzCard(c, "LANCAR", new Date("2026-12-15T00:00:00Z"));
    expect(r.repetitions).toBe(1);
    expect(r.sync_version).toBe(c.sync_version + 1);
  });

  it("jurnal terenkripsi: tanpa kunci ditolak, isi tidak bocor ke outbox", async () => {
    await expect(saveJournal({ entry_type: "MUHASABAH_MALAM", content: { title: "x", body: "y" } })).rejects.toThrow("kunci");
    keyring.set((await createVault("passphrase-kuat", 1000)).masterKey);
    const j = await saveJournal({ entry_type: "TADABBUR_AYAT", surah_number: 94, ayah_number: 5, content: { title: "Kemudahan", body: "bersama kesulitan ada kemudahan" } });
    expect(JSON.stringify(await getDb().outbox.toArray())).not.toContain("kemudahan");
    expect((await readJournal(j)).body).toBe("bersama kesulitan ada kemudahan");
    const h = await convertJournalToHabit(j, "Bersyukur 3 hal tiap malam");
    expect(h.category).toBe("CUSTOM");
    expect(h.is_active).toBe(true);
    expect((await getDb().tadabbur_journals.get(j.id))?.converted_habit_id).toBe(h.id);
    await expect(convertJournalToHabit((await getDb().tadabbur_journals.get(j.id))!, "lagi")).rejects.toThrow();
  });

  it("aset zakat terenkripsi dengan haul, dan pembayaran memulai haul baru", async () => {
    keyring.set((await createVault("passphrase-kuat", 1000)).masterKey);
    const z = await saveZakatAsset({ asset_type: "TABUNGAN_DEPOSITO", detail: { amount: 150_000_000 }, nisab_reached_date: "2026-01-01" });
    expect(z.encrypted_amount).not.toContain("150000000");
    expect(JSON.stringify(await getDb().outbox.toArray())).not.toContain("150000000");
    expect(z.next_haul_due_date).toBe("2026-12-21");
    expect((await readZakatAsset(z)).amount).toBe(150_000_000);
    const paid = await markZakatPaid(z, "2026-12-21");
    expect(paid.is_paid_current_cycle).toBe(true);
    expect(paid.next_haul_due_date).toBe("2027-12-10");
    await expect(saveZakatAsset({ asset_type: "TABUNGAN_DEPOSITO", detail: { amount: -1 } })).rejects.toThrow();
  });

  it("habit fardhu tidak bisa dinonaktifkan, sunnah bisa diaktifkan", async () => {
    await expect(setHabitActive(DEFAULT_HABITS[0], false)).rejects.toThrow();
    const dhuha = DEFAULT_HABITS.find((h) => h.code === "DHUHA")!;
    expect((await setHabitActive(dhuha, true)).is_active).toBe(true);
  });
});
