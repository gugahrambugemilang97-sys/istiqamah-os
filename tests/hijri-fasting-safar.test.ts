import { describe, expect, it } from "vitest";
import { formatHijri, toHijri } from "@/lib/fikih/hijri";
import { fastingInfo } from "@/lib/fikih/fasting";
import { detectSafar, haversineKm } from "@/lib/fikih/safar";

describe("Hijriah", () => {
  it("1 Ramadhan 1447 H jatuh 18–19 Februari 2026 (Umm al-Qura)", () => {
    const h = toHijri("2026-02-18");
    expect(h.month).toBe(9);
    expect(h.year).toBe(1447);
    expect(h.day).toBe(1);
  });

  it("koreksi offset -2..+2 menggeser hari dan dibatasi", () => {
    const base = toHijri("2026-12-14");
    expect(toHijri("2026-12-14", 1).day).toBe(base.day + 1);
    expect(toHijri("2026-12-14", -1).day).toBe(base.day - 1);
    expect(toHijri("2026-12-14", 5)).toEqual(toHijri("2026-12-14", 2));
  });

  it("format bahasa Indonesia", () => {
    expect(formatHijri({ day: 5, month: 7, year: 1448 })).toBe("5 Rajab 1448 H");
  });
});

describe("kalender puasa", () => {
  it("Idul Fitri haram berpuasa dan menimpa anjuran lain", () => {
    // 1 Syawal 1447 ≈ 20 Maret 2026 (Umm al-Qura)
    const info = fastingInfo("2026-03-20");
    expect(info).toHaveLength(1);
    expect(info[0].kind).toBe("HARAM");
  });

  it("Senin & Kamis dianjurkan di luar Ramadhan", () => {
    expect(fastingInfo("2026-12-14").map((f) => f.kind)).toContain("SENIN_KAMIS"); // Senin
    expect(fastingInfo("2026-12-15").map((f) => f.kind)).not.toContain("SENIN_KAMIS"); // Selasa
  });

  it("Ayyamul Bidh 13–15 Hijriah", () => {
    // cari tanggal 13 bulan Hijriah pada Desember 2026
    const keys = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
    const bidh = keys.filter((k) => fastingInfo(k).some((f) => f.kind === "AYYAMUL_BIDH"));
    expect(bidh.length).toBe(3);
    expect(bidh.map((k) => toHijri(k).day)).toEqual([13, 14, 15]);
  });

  it("Arafah 9 Dzulhijjah, hari Tasyrik haram", () => {
    const keys = Array.from({ length: 40 }, (_, i) => {
      const d = new Date(2026, 4, 1 + i);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    });
    const arafah = keys.find((k) => fastingInfo(k).some((f) => f.kind === "ARAFAH"));
    expect(arafah).toBeDefined();
    expect(toHijri(arafah!)).toMatchObject({ month: 12, day: 9 });
    const tasyrik = keys.filter((k) => fastingInfo(k)[0]?.kind === "HARAM");
    expect(tasyrik.length).toBe(4); // 10, 11, 12, 13 Dzulhijjah
  });
});

describe("safar", () => {
  it("Jakarta → Bandung (±120 km) terdeteksi safar dengan ambang 85 km", () => {
    const r = detectSafar({ latitude: -6.1754, longitude: 106.8272 }, { latitude: -6.9175, longitude: 107.6191 });
    expect(r.isSafar).toBe(true);
    expect(r.distanceKm).toBeGreaterThan(110);
    expect(r.distanceKm).toBeLessThan(130);
  });

  it("Jakarta → Bogor (±45 km) bukan safar", () => {
    const r = detectSafar({ latitude: -6.1754, longitude: 106.8272 }, { latitude: -6.5971, longitude: 106.806 });
    expect(r.isSafar).toBe(false);
  });

  it("ambang dapat diubah", () => {
    const a = { latitude: 0, longitude: 0 };
    const b = { latitude: 0, longitude: 0.5 }; // ±55,6 km
    expect(haversineKm(a, b)).toBeCloseTo(55.6, 0);
    expect(detectSafar(a, b, 50).isSafar).toBe(true);
  });
});
