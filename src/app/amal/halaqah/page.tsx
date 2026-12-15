"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Copy, Heart, LogOut, Users } from "lucide-react";
import clsx from "clsx";
import { useApp } from "@/components/app-provider";
import { PageHeader } from "@/components/page-header";
import { api, ApiError, cachedAccount, sendHalaqahSignals } from "@/lib/sync/cloud";
import { FARDHU_PRAYERS } from "@/lib/types";
import { PRAYER_LABELS } from "@/lib/fikih/prayer-times";

interface Circle {
  id: string;
  name: string;
  invite_code: string;
  share_anonymous_stats: boolean;
  is_owner: boolean;
}
interface Summary {
  member_count: number;
  sharing_count: number;
  hidden: boolean;
  prayers: Record<string, number> | null;
}
interface Doa {
  id: string;
  content: string;
  aamiin_count: number;
  created_at: string;
  is_mine: boolean;
  author_name: string | null;
  i_aamiin: boolean;
}

const inputCls = "min-w-0 flex-1 rounded-xl border border-stone-200 bg-transparent px-3 py-2 text-sm dark:border-night-700";

function CircleCard({ c, today, onChange }: { c: Circle; today: string; onChange: () => void }) {
  const [s, setS] = useState<Summary | null>(null);
  const [posts, setPosts] = useState<Doa[]>([]);
  const [doa, setDoa] = useState("");
  const [anon, setAnon] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    setS(await api<Summary>(`/api/halaqah/${c.id}?date=${today}`));
    setPosts((await api<{ posts: Doa[] }>(`/api/halaqah/${c.id}/doa`)).posts);
  }, [c.id, today]);
  useEffect(() => {
    void load().catch((e) => setErr(String(e.message)));
  }, [load]);

  return (
    <section className="space-y-3 rounded-3xl bg-white p-4 dark:bg-night-800">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="font-semibold">{c.name}</h2>
          <button
            className="flex items-center gap-1 text-xs text-stone-500"
            onClick={() => void navigator.clipboard?.writeText(c.invite_code)}
            aria-label="Salin kode undangan"
          >
            Kode undangan <span className="font-mono font-semibold tracking-wider">{c.invite_code}</span> <Copy size={12} />
          </button>
        </div>
        <span className="flex items-center gap-1 text-xs text-stone-400">
          <Users size={13} /> {s?.member_count ?? "…"}/7
        </span>
      </div>

      {s && (s.hidden ? (
        <p className="rounded-2xl bg-stone-50 p-3 text-xs text-stone-500 dark:bg-night-700">
          Ringkasan muncul setelah minimal 3 anggota berbagi statistik, agar status siapa pun tidak bisa ditebak.
        </p>
      ) : (
        <ul className="grid grid-cols-5 gap-1 text-center">
          {FARDHU_PRAYERS.map((p) => (
            <li key={p} className="rounded-2xl bg-sage-50 px-1 py-2 dark:bg-night-700">
              <div className="text-lg font-semibold">
                {s.prayers?.[p]}
                <span className="text-xs font-normal text-stone-400">/{s.sharing_count}</span>
              </div>
              <div className="text-[11px] text-stone-500">{PRAYER_LABELS[p]}</div>
            </li>
          ))}
        </ul>
      ))}
      {s && !s.hidden && s.prayers && (
        <p className="text-sm text-stone-600 dark:text-stone-300">
          {s.prayers.fajr} dari {s.sharing_count} anggota lingkaran Anda telah menunaikan Subuh hari ini.
        </p>
      )}

      <label className="flex items-center justify-between text-xs text-stone-500">
        Bagikan status shalat saya secara anonim
        <input
          type="checkbox"
          className="h-4 w-4 accent-sage-600"
          checked={c.share_anonymous_stats}
          onChange={async (e) => {
            await api(`/api/halaqah/${c.id}`, { method: "PATCH", body: { share: e.target.checked } });
            onChange();
          }}
        />
      </label>

      <div className="space-y-2 border-t border-stone-100 pt-3 dark:border-night-700">
        <h3 className="text-sm font-semibold">Doa Wall</h3>
        <form
          className="space-y-1"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api(`/api/halaqah/${c.id}/doa`, { body: { content: doa, anonymous: anon } });
              setDoa("");
              await load();
            } catch (e) {
              setErr(e instanceof Error ? e.message : String(e));
            }
          }}
        >
          <div className="flex gap-2">
            <input className={inputCls} value={doa} onChange={(e) => setDoa(e.target.value)} maxLength={500} placeholder="Titip doa…" />
            <button className="shrink-0 rounded-xl bg-sage-600 px-3 text-sm text-white">Kirim</button>
          </div>
          <label className="flex items-center gap-2 text-xs text-stone-500">
            <input type="checkbox" className="accent-sage-600" checked={anon} onChange={(e) => setAnon(e.target.checked)} /> Kirim sebagai anonim
          </label>
        </form>
        <ul className="space-y-2">
          {posts.map((p) => (
            <li key={p.id} className="rounded-2xl bg-stone-50 p-3 text-sm dark:bg-night-700">
              <p className="whitespace-pre-wrap">{p.content}</p>
              <div className="mt-1 flex items-center justify-between text-xs text-stone-400">
                <span>
                  {p.is_mine ? "Doa Anda" : p.author_name ?? "Hamba Allah"} · {new Date(p.created_at).toLocaleDateString("id-ID")}
                </span>
                <button
                  disabled={p.i_aamiin}
                  onClick={async () => {
                    await api(`/api/doa/${p.id}/aamiin`, { body: {} });
                    await load();
                  }}
                  className={clsx("flex items-center gap-1 rounded-full px-2 py-0.5", p.i_aamiin ? "text-rose-500" : "border border-stone-200 dark:border-night-600")}
                >
                  <Heart size={12} className={p.i_aamiin ? "fill-rose-500" : ""} /> Aamiin {p.aamiin_count > 0 && p.aamiin_count}
                </button>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-[11px] text-stone-400">Doa otomatis hilang setelah 7 hari.</p>
      </div>
      <button
        className="flex items-center gap-1 text-xs text-red-600"
        onClick={async () => {
          await api(`/api/halaqah/${c.id}`, { method: "DELETE", body: {} });
          onChange();
        }}
      >
        <LogOut size={12} /> Keluar dari lingkaran
      </button>
      {err && <p className="text-xs text-red-600">{err}</p>}
    </section>
  );
}

export default function HalaqahPage() {
  const { today, todayLogs, habits } = useApp();
  const done = todayLogs
    .filter((l) => l.execution_status !== "MISSED" && l.execution_status !== "UDZUR_EXEMPT")
    .map((l) => habits.find((h) => h.id === l.habit_id))
    .filter((h) => h?.category === "FARDHU" && h.anchor_prayer)
    .map((h) => h!.anchor_prayer as string);
  const [circles, setCircles] = useState<Circle[] | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const doneKey = done.sort().join(",");
  const load = useCallback(async () => {
    try {
      await sendHalaqahSignals(today, doneKey ? doneKey.split(",") : []).catch(() => {});
      setCircles((await api<{ circles: Circle[] }>("/api/halaqah")).circles);
      setNeedLogin(false);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 503)) setNeedLogin(true);
      else setErr(e instanceof Error ? e.message : String(e));
    }
  }, [today, doneKey]);
  useEffect(() => {
    if (!cachedAccount()) setNeedLogin(true);
    void load();
  }, [load]);

  const act = (fn: () => Promise<unknown>) => async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await fn();
      setErr(null);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Halaqah"
        subtitle="Lingkaran kecil privat (maks. 7). Tanpa papan peringkat: hanya rasio anonim, tanpa membuka siapa yang belum."
        back="/amal"
      />
      {needLogin ? (
        <p className="rounded-3xl bg-white p-4 text-sm dark:bg-night-800">
          Halaqah membutuhkan akun. Masuk atau daftar di{" "}
          <Link href="/settings" className="text-sage-700 underline dark:text-sage-100">
            Pengaturan → Akun & sinkronisasi cloud
          </Link>
          .
        </p>
      ) : (
        <>
          <div className="space-y-2 rounded-3xl bg-white p-4 dark:bg-night-800">
            <form className="flex gap-2" onSubmit={act(async () => { await api("/api/halaqah", { body: { name } }); setName(""); })}>
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama lingkaran baru" maxLength={100} />
              <button className="shrink-0 rounded-xl bg-sage-600 px-3 text-sm text-white">Buat</button>
            </form>
            <form className="flex gap-2" onSubmit={act(async () => { await api("/api/halaqah/join", { body: { code } }); setCode(""); })}>
              <input className={inputCls + " font-mono uppercase"} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Kode undangan" maxLength={12} />
              <button className="shrink-0 rounded-xl border border-stone-200 px-3 text-sm dark:border-night-700">Gabung</button>
            </form>
            {err && <p className="text-sm text-red-600">{err}</p>}
          </div>
          {circles?.length === 0 && <p className="text-sm text-stone-400">Belum ada lingkaran. Buat satu dan bagikan kodenya ke sahabat.</p>}
          {circles?.map((c) => <CircleCard key={c.id} c={c} today={today} onChange={() => void load()} />)}
        </>
      )}
    </div>
  );
}
