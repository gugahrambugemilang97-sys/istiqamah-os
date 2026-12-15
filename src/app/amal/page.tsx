"use client";
import Link from "next/link";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { BookOpenText, Calculator, CircleDot, NotebookPen, Plus, Users } from "lucide-react";
import clsx from "clsx";
import { useApp } from "@/components/app-provider";
import { PageHeader } from "@/components/page-header";
import { getDb } from "@/lib/db/schema";
import { createCustomHabit, setHabitActive } from "@/lib/db/repo-fase2";
import { isDue } from "@/lib/quran/srs";

export default function AmalPage() {
  const { habits, now } = useApp();
  const cards = useLiveQuery(() => getDb().tahfidz_srs_cards.toArray(), []) ?? [];
  const due = cards.filter((c) => !c.deleted_at && isDue(c, now)).length;
  const [title, setTitle] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const modules = [
    { href: "/amal/tasbih", icon: CircleDot, title: "Tasbih digital", hint: "Ketuk layar atau tombol spasi" },
    { href: "/amal/tahfidz", icon: BookOpenText, title: "Tahfidz & muraja'ah", hint: due ? `${due} hafalan jatuh tempo` : "Jadwal muraja'ah otomatis" },
    { href: "/amal/jurnal", icon: NotebookPen, title: "Jurnal tadabbur & muhasabah", hint: "Terenkripsi end-to-end" },
    { href: "/amal/zakat", icon: Calculator, title: "Zakat mal & haul", hint: "Nominal terenkripsi" },
    { href: "/amal/halaqah", icon: Users, title: "Halaqah", hint: "Lingkaran privat & Doa Wall" },
  ];

  const manageable = habits.filter((h) => h.category !== "FARDHU" && !h.deleted_at);

  return (
    <div className="space-y-5">
      <PageHeader title="Amal" subtitle="Alat ibadah harian, hafalan, jurnal, dan zakat." />
      <div className="grid grid-cols-2 gap-3">
        {modules.map(({ href, icon: Icon, title, hint }) => (
          <Link key={href} href={href} className="rounded-3xl bg-white p-4 dark:bg-night-800">
            <Icon className="mb-2 text-sage-600" size={24} />
            <div className="font-semibold leading-tight">{title}</div>
            <div className={clsx("mt-1 text-xs", href.includes("tahfidz") && due ? "text-amber-600" : "text-stone-500")}>{hint}</div>
          </Link>
        ))}
      </div>

      <section className="space-y-3 rounded-3xl bg-white p-4 dark:bg-night-800">
        <div>
          <h2 className="font-semibold">Target harian</h2>
          <p className="text-xs text-stone-500">
            Amalan yang aktif masuk ke perhitungan Indeks Istiqamah. Yang nonaktif tetap bisa dicatat sebagai bonus. Shalat fardhu selalu aktif.
          </p>
        </div>
        <ul className="divide-y divide-stone-100 dark:divide-night-700">
          {manageable.map((h) => (
            <li key={h.id} className="flex items-center justify-between py-2 text-sm">
              <span>
                {h.title}
                <span className="ml-2 text-xs text-stone-400">bobot {h.weight_score}</span>
              </span>
              <input
                type="checkbox"
                aria-label={`Jadikan ${h.title} target`}
                className="h-5 w-5 accent-sage-600"
                checked={h.is_active}
                onChange={(e) => void setHabitActive(h, e.target.checked)}
              />
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await createCustomHabit(title);
              setTitle("");
              setErr(null);
            } catch (e) {
              setErr(e instanceof Error ? e.message : String(e));
            }
          }}
        >
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            placeholder="Tambah habit sendiri…"
            className="min-w-0 flex-1 rounded-xl border border-stone-200 bg-transparent px-3 py-2 text-sm dark:border-night-700"
          />
          <button className="shrink-0 rounded-xl bg-sage-600 px-3 text-white" aria-label="Tambah habit">
            <Plus size={18} />
          </button>
        </form>
        {err && <p className="text-sm text-red-600">{err}</p>}
      </section>
    </div>
  );
}
