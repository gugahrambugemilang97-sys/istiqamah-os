"use client";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { AlertTriangle, Trash2 } from "lucide-react";
import clsx from "clsx";
import { useApp } from "@/components/app-provider";
import { PageHeader } from "@/components/page-header";
import { getDb } from "@/lib/db/schema";
import { addTahfidzCard, deleteTahfidzCard, reviewTahfidzCard } from "@/lib/db/repo-fase2";
import { GRADE_LABELS, isDue, type ReviewGrade } from "@/lib/quran/srs";
import { ayahCount, SURAH_NAMES, surahName } from "@/lib/quran/surahs";
import { mutasyabihatFor } from "@/lib/quran/mutasyabihat";
import type { TahfidzSrsCard } from "@/lib/types";

const LEVEL_STYLE: Record<TahfidzSrsCard["mastery_level"], string> = {
  BARU: "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-200",
  RAGU: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-200",
  MUTQIN: "bg-sage-100 text-sage-700 dark:bg-sage-700/40 dark:text-sage-100",
};

function relDays(iso: string, now: Date) {
  const d = Math.ceil((new Date(iso).getTime() - now.getTime()) / 86_400_000);
  return d <= 0 ? "hari ini" : d === 1 ? "besok" : `${d} hari lagi`;
}

export default function TahfidzPage() {
  const { now } = useApp();
  const cards = (useLiveQuery(() => getDb().tahfidz_srs_cards.toArray(), []) ?? []).filter((c) => !c.deleted_at);
  const due = cards.filter((c) => isDue(c, now)).sort((a, b) => a.next_review_at.localeCompare(b.next_review_at));
  const upcoming = cards.filter((c) => !isDue(c, now)).sort((a, b) => a.next_review_at.localeCompare(b.next_review_at));

  const [surah, setSurah] = useState(78);
  const [start, setStart] = useState(1);
  const [end, setEnd] = useState(ayahCount(78));
  const [err, setErr] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);

  const preview = mutasyabihatFor(surah, start, end);

  return (
    <div className="space-y-5">
      <PageHeader title="Tahfidz & muraja'ah" subtitle="Jadwal ulang otomatis berdasarkan kelancaran hafalan." back="/amal" />

      <form
        className="space-y-2 rounded-3xl bg-white p-4 dark:bg-night-800"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await addTahfidzCard(surah, start, end);
            setErr(null);
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
          }
        }}
      >
        <h2 className="font-semibold">Tambah hafalan</h2>
        <select
          value={surah}
          onChange={(e) => {
            const n = Number(e.target.value);
            setSurah(n);
            setStart(1);
            setEnd(ayahCount(n));
          }}
          className="w-full rounded-xl border border-stone-200 bg-transparent px-2 py-2 text-sm dark:border-night-700"
          aria-label="Surah"
        >
          {SURAH_NAMES.map((n, i) => (
            <option key={n} value={i + 1}>
              {i + 1}. {n} ({ayahCount(i + 1)} ayat)
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2 text-sm">
          Ayat
          <input type="number" min={1} max={ayahCount(surah)} value={start} onChange={(e) => setStart(Number(e.target.value))} className="w-16 min-w-0 rounded-xl border border-stone-200 bg-transparent px-2 py-2 dark:border-night-700" aria-label="Ayat awal" />
          sampai
          <input type="number" min={1} max={ayahCount(surah)} value={end} onChange={(e) => setEnd(Number(e.target.value))} className="w-16 min-w-0 rounded-xl border border-stone-200 bg-transparent px-2 py-2 dark:border-night-700" aria-label="Ayat akhir" />
          <button className="ml-auto shrink-0 rounded-xl bg-sage-600 px-3 py-2 text-white">Tambah</button>
        </div>
        {preview.length > 0 && (
          <p className="flex gap-1 text-xs text-amber-700 dark:text-amber-300">
            <AlertTriangle size={14} className="shrink-0" /> Rentang ini memuat {preview.length} kelompok ayat mutasyabihat.
          </p>
        )}
        {err && <p className="text-sm text-red-600">{err}</p>}
      </form>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-400">Jatuh tempo ({due.length})</h2>
        {due.length === 0 && <p className="text-sm text-stone-400">Tidak ada muraja'ah hari ini.</p>}
        {due.map((c) => {
          const warn = mutasyabihatFor(c.surah_number, c.ayah_start, c.ayah_end);
          const open = active === c.id;
          return (
            <div key={c.id} className="rounded-2xl border border-amber-200 bg-white p-4 dark:border-amber-900/50 dark:bg-night-800">
              <button className="flex w-full items-center justify-between text-left" onClick={() => setActive(open ? null : c.id)}>
                <span className="font-medium">
                  {surahName(c.surah_number)} {c.ayah_start}–{c.ayah_end}
                </span>
                <span className={clsx("rounded-full px-2 py-0.5 text-xs", LEVEL_STYLE[c.mastery_level])}>{c.mastery_level}</span>
              </button>
              {open && (
                <div className="mt-3 space-y-3">
                  {warn.map((w) => (
                    <div key={w.id} className="rounded-xl bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                      <div className="flex items-center gap-1 font-semibold">
                        <AlertTriangle size={13} /> Awas mutasyabihat
                      </div>
                      {w.note}. Bandingkan dengan:{" "}
                      {w.others.slice(0, 6).map((o) => `${surahName(o.surah)} ${o.ayah}`).join(", ")}
                      {w.others.length > 6 ? ` dan ${w.others.length - 6} lainnya` : ""}.
                    </div>
                  ))}
                  <p className="text-xs text-stone-500">Setorkan hafalan (sendiri atau ke guru), lalu nilai kelancarannya:</p>
                  <div className="grid grid-cols-2 gap-2">
                    {(Object.keys(GRADE_LABELS) as ReviewGrade[]).map((g) => (
                      <button
                        key={g}
                        onClick={() => {
                          void reviewTahfidzCard(c, g);
                          setActive(null);
                        }}
                        className={clsx(
                          "rounded-xl border px-2 py-2 text-sm",
                          g === "LUPA" ? "border-red-200 text-red-700 dark:border-red-900" : "border-stone-200 dark:border-night-700",
                        )}
                      >
                        {GRADE_LABELS[g]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>

      {upcoming.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-400">Berikutnya</h2>
          <ul className="divide-y divide-stone-100 rounded-2xl bg-white px-4 dark:divide-night-700 dark:bg-night-800">
            {upcoming.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="flex-1">
                  {surahName(c.surah_number)} {c.ayah_start}–{c.ayah_end}
                  <span className="block text-xs text-stone-400">
                    {relDays(c.next_review_at, now)} · interval {c.interval_days} hari
                  </span>
                </span>
                <span className={clsx("rounded-full px-2 py-0.5 text-xs", LEVEL_STYLE[c.mastery_level])}>{c.mastery_level}</span>
                <button aria-label="Hapus hafalan" onClick={() => void deleteTahfidzCard(c)} className="text-stone-300 hover:text-red-500">
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-xs text-stone-400">
        Penjadwalan memakai algoritma SM-2. Daftar mutasyabihat masih kurasi awal (14 kelompok) dan akan dilengkapi.
      </p>
    </div>
  );
}
