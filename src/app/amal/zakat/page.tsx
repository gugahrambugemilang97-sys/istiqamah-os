"use client";
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { CheckCircle2, Trash2 } from "lucide-react";
import { useApp } from "@/components/app-provider";
import { PageHeader } from "@/components/page-header";
import { VaultGate } from "@/components/vault-gate";
import { getDb } from "@/lib/db/schema";
import { deleteZakatAsset, markZakatPaid, readZakatAsset, saveZakatAsset } from "@/lib/db/repo-fase2";
import {
  ASSET_LABELS,
  assetValue,
  daysUntil,
  formatRupiah,
  HAUL_DAYS,
  NISAB_GOLD_GRAMS,
  summarize,
  ZAKAT_RATE,
  type ZakatAssetDetail,
  type ZakatAssetType,
} from "@/lib/zakat/calc";
import type { ZakatPortfolio } from "@/lib/types";

const inputCls = "w-full rounded-xl border border-stone-200 bg-transparent px-3 py-2 text-sm dark:border-night-700";
const PRICE_KEY = "zakat-gold-price";

function num(v: string): number | undefined {
  const n = Number(v.replace(/[^\d.]/g, ""));
  return v.trim() === "" || !Number.isFinite(n) ? undefined : n;
}

export default function ZakatPage() {
  const { today } = useApp();
  const rows = (useLiveQuery(() => getDb().zakat_portfolios.toArray(), []) ?? []).filter((z) => !z.deleted_at);
  const [details, setDetails] = useState<Record<string, ZakatAssetDetail>>({});
  const [price, setPrice] = useState("");
  const [type, setType] = useState<ZakatAssetType>("TABUNGAN_DEPOSITO");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [gold, setGold] = useState("");
  const [debt, setDebt] = useState("");
  const [since, setSince] = useState("");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => setPrice(localStorage.getItem(PRICE_KEY) ?? ""), []);
  const rowsKey = rows.map((r) => `${r.id}:${r.sync_version}`).join(",");
  useEffect(() => {
    Promise.all(rows.map(async (r) => [r.id, await readZakatAsset(r).catch(() => ({}))] as const)).then((e) => setDetails(Object.fromEntries(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowsKey]);

  const prices = { gold_per_gram: num(price) ?? 0 };
  let summary: ReturnType<typeof summarize> | null = null;
  try {
    summary = summarize(rows.map((r) => ({ type: r.asset_type, detail: details[r.id] ?? {} })), prices);
  } catch {
    summary = null;
  }

  const haulRows = rows.filter((r) => r.asset_type !== "PENGHASILAN" && r.next_haul_due_date);
  const nearest = haulRows.sort((a, b) => a.next_haul_due_date!.localeCompare(b.next_haul_due_date!))[0];

  return (
    <div className="space-y-5">
      <PageHeader title="Zakat mal" subtitle="Hitung nisab, zakat, dan hitung mundur haul. Nominal dienkripsi di perangkat." back="/amal" />

      <section className="space-y-2 rounded-3xl bg-white p-4 dark:bg-night-800">
        <label className="block text-sm">
          Harga emas per gram (Rp)
          <input
            inputMode="numeric"
            className={inputCls}
            value={price}
            placeholder="Isi harga emas hari ini"
            onChange={(e) => {
              setPrice(e.target.value);
              localStorage.setItem(PRICE_KEY, e.target.value);
            }}
          />
        </label>
        <p className="text-xs text-stone-500">
          Cek harga emas terbaru (mis. di situs BAZNAS atau penjual emas resmi), lalu isi di sini. Harga otomatis menyusul di fase backend.
        </p>
        {summary && (
          <div className="grid grid-cols-2 gap-2 pt-1 text-sm">
            <div className="rounded-2xl bg-stone-50 p-3 dark:bg-night-700">
              <div className="text-xs text-stone-400">Nisab ({NISAB_GOLD_GRAMS} g emas)</div>
              <div className="font-semibold">{formatRupiah(summary.nisab)}</div>
            </div>
            <div className="rounded-2xl bg-stone-50 p-3 dark:bg-night-700">
              <div className="text-xs text-stone-400">Total harta</div>
              <div className="font-semibold">{formatRupiah(summary.wealthTotal)}</div>
            </div>
            <div className="col-span-2 rounded-2xl bg-sage-100 p-3 dark:bg-sage-700/40">
              <div className="text-xs text-sage-700 dark:text-sage-100">Zakat mal ({ZAKAT_RATE * 100}%)</div>
              <div className="text-xl font-semibold">{summary.reachesNisab ? formatRupiah(summary.zakatMal) : "Belum mencapai nisab"}</div>
              {nearest && (
                <div className="mt-1 text-xs">
                  {(() => {
                    const d = daysUntil(nearest.next_haul_due_date!, today);
                    return d > 0 ? `Haul jatuh tempo ${nearest.next_haul_due_date} (${d} hari lagi)` : `Haul sudah jatuh tempo sejak ${nearest.next_haul_due_date}`;
                  })()}
                </div>
              )}
            </div>
            {summary.income.monthly > 0 && (
              <div className="col-span-2 rounded-2xl bg-stone-50 p-3 dark:bg-night-700">
                <div className="text-xs text-stone-400">Zakat penghasilan per bulan (nisab {formatRupiah(summary.income.nisabMonthly)})</div>
                <div className="font-semibold">{summary.income.due ? formatRupiah(summary.income.zakat) : "Di bawah nisab bulanan"}</div>
              </div>
            )}
          </div>
        )}
      </section>

      <VaultGate what="Portofolio zakat">
        <form
          className="space-y-2 rounded-3xl bg-white p-4 dark:bg-night-800"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const detail: ZakatAssetDetail =
                type === "EMAS_PERAK" ? { label, gold_grams: num(gold) } : { label, amount: num(amount), ...(type === "PERNIAGAAN" ? { liabilities: num(debt) } : {}) };
              await saveZakatAsset({ asset_type: type, detail, nisab_reached_date: type === "PENGHASILAN" ? null : since || null });
              setLabel(""); setAmount(""); setGold(""); setDebt(""); setSince(""); setErr(null);
            } catch (e) {
              setErr(e instanceof Error ? e.message : String(e));
            }
          }}
        >
          <h2 className="font-semibold">Tambah aset</h2>
          <select value={type} onChange={(e) => setType(e.target.value as ZakatAssetType)} className={inputCls} aria-label="Jenis aset">
            {(Object.keys(ASSET_LABELS) as ZakatAssetType[]).map((t) => (
              <option key={t} value={t}>{ASSET_LABELS[t]}</option>
            ))}
          </select>
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Keterangan (mis. Tabungan BSI)" className={inputCls} />
          {type === "EMAS_PERAK" ? (
            <input inputMode="decimal" value={gold} onChange={(e) => setGold(e.target.value)} placeholder="Berat emas (gram)" className={inputCls} />
          ) : (
            <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={type === "PENGHASILAN" ? "Penghasilan bersih per bulan (Rp)" : type === "PERNIAGAAN" ? "Aset lancar usaha (Rp)" : "Nilai (Rp)"} className={inputCls} />
          )}
          {type === "PERNIAGAAN" && <input inputMode="numeric" value={debt} onChange={(e) => setDebt(e.target.value)} placeholder="Utang jatuh tempo (Rp)" className={inputCls} />}
          {type !== "PENGHASILAN" && (
            <label className="block text-xs text-stone-500">
              Tanggal harta mencapai nisab (awal haul {HAUL_DAYS} hari)
              <input type="date" value={since} onChange={(e) => setSince(e.target.value)} className={inputCls + " mt-1"} />
            </label>
          )}
          <button className="w-full rounded-xl bg-sage-600 py-2 text-sm text-white">Simpan terenkripsi</button>
          {err && <p className="text-sm text-red-600">{err}</p>}
        </form>

        <ul className="mt-4 space-y-2">
          {rows.map((r: ZakatPortfolio) => {
            const d = details[r.id] ?? {};
            const left = r.next_haul_due_date ? daysUntil(r.next_haul_due_date, today) : null;
            return (
              <li key={r.id} className="rounded-2xl bg-white p-4 text-sm dark:bg-night-800">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-stone-400">{ASSET_LABELS[r.asset_type]}</div>
                    <div className="font-medium">{d.label || ASSET_LABELS[r.asset_type]}</div>
                    <div>{prices.gold_per_gram > 0 || r.asset_type !== "EMAS_PERAK" ? formatRupiah(assetValue(r.asset_type, d, prices)) : `${d.gold_grams ?? 0} g`}</div>
                  </div>
                  <button aria-label="Hapus aset" onClick={() => void deleteZakatAsset(r)} className="text-stone-300 hover:text-red-500">
                    <Trash2 size={15} />
                  </button>
                </div>
                {left !== null && (
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span className={left <= 0 ? "text-amber-600" : "text-stone-500"}>
                      {left > 0 ? `Haul ${r.next_haul_due_date} · ${left} hari lagi` : `Haul jatuh tempo (${r.next_haul_due_date})`}
                      {r.is_paid_current_cycle && left > 0 ? " · siklus lalu lunas" : ""}
                    </span>
                    {left <= 0 && (
                      <button onClick={() => void markZakatPaid(r, today)} className="flex items-center gap-1 rounded-lg bg-sage-600 px-2 py-1 text-white">
                        <CheckCircle2 size={12} /> Sudah bayar
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </VaultGate>
      <p className="text-xs text-stone-400">
        Asumsi perhitungan (bukan fatwa): nisab 85 g emas, tarif 2,5%, harta digabung, haul {HAUL_DAYS} hari Hijriah, zakat penghasilan dengan nisab bulanan.
        Konsultasikan kasus khusus dengan amil atau ustadz.
      </p>
    </div>
  );
}
