"use client";
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { CheckCircle2, Repeat, Trash2 } from "lucide-react";
import clsx from "clsx";
import { PageHeader } from "@/components/page-header";
import { VaultGate } from "@/components/vault-gate";
import { getDb } from "@/lib/db/schema";
import { convertJournalToHabit, deleteJournal, readJournal, saveJournal } from "@/lib/db/repo-fase2";
import { ayahCount, SURAH_NAMES, surahName } from "@/lib/quran/surahs";
import type { JournalContent, JournalType, TadabburJournal } from "@/lib/types";

const TYPES: { code: JournalType; label: string }[] = [
  { code: "MUHASABAH_MALAM", label: "Muhasabah malam" },
  { code: "TADABBUR_AYAT", label: "Tadabbur ayat" },
  { code: "KAJIAN_NOTE", label: "Catatan kajian" },
];

const MUHASABAH_PROMPTS = [
  { key: "syukur", q: "Nikmat apa yang paling saya syukuri hari ini?" },
  { key: "lalai", q: "Di mana saya lalai atau berbuat salah hari ini?" },
  { key: "perbaiki", q: "Satu hal yang akan saya perbaiki besok?" },
];

const inputCls = "w-full rounded-xl border border-stone-200 bg-transparent px-3 py-2 text-sm dark:border-night-700";

function Entry({ j }: { j: TadabburJournal }) {
  const [c, setC] = useState<JournalContent | null>(null);
  const [err, setErr] = useState(false);
  const [open, setOpen] = useState(false);
  const [habit, setHabit] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    readJournal(j).then(setC).catch(() => setErr(true));
  }, [j]);
  const label = TYPES.find((t) => t.code === j.entry_type)?.label;
  return (
    <li className="rounded-2xl bg-white p-4 dark:bg-night-800">
      <button className="w-full text-left" onClick={() => setOpen(!open)}>
        <div className="text-xs text-stone-400">
          {label}
          {j.surah_number ? ` · ${surahName(j.surah_number)} ${j.ayah_number ?? ""}` : ""} · {new Date(j.client_updated_at ?? Date.now()).toLocaleDateString("id-ID")}
        </div>
        <div className="font-medium">{err ? "Tidak dapat didekripsi" : c ? c.title || c.body.slice(0, 60) : "…"}</div>
      </button>
      {open && c && (
        <div className="mt-2 space-y-3 text-sm">
          {c.answers &&
            MUHASABAH_PROMPTS.filter((p) => c.answers?.[p.key]).map((p) => (
              <div key={p.key}>
                <div className="text-xs text-stone-400">{p.q}</div>
                <p className="whitespace-pre-wrap">{c.answers![p.key]}</p>
              </div>
            ))}
          {c.body && <p className="whitespace-pre-wrap">{c.body}</p>}
          {j.converted_habit_id ? (
            <p className="flex items-center gap-1 text-xs text-sage-700 dark:text-sage-100">
              <CheckCircle2 size={14} /> Sudah menjadi habit harian
            </p>
          ) : (
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await convertJournalToHabit(j, habit || c.title);
                  setMsg("Habit ditambahkan ke target harian");
                } catch (e) {
                  setMsg(e instanceof Error ? e.message : String(e));
                }
              }}
            >
              <input value={habit} onChange={(e) => setHabit(e.target.value)} placeholder={c.title || "Nama habit"} maxLength={120} className={inputCls} />
              <button className="flex shrink-0 items-center gap-1 rounded-xl bg-sage-600 px-3 text-xs text-white">
                <Repeat size={14} /> Jadikan habit
              </button>
            </form>
          )}
          {msg && <p className="text-xs text-stone-500">{msg}</p>}
          <button onClick={() => void deleteJournal(j)} className="flex items-center gap-1 text-xs text-red-600">
            <Trash2 size={13} /> Hapus
          </button>
        </div>
      )}
    </li>
  );
}

export default function JurnalPage() {
  const entries = (useLiveQuery(() => getDb().tadabbur_journals.toArray(), []) ?? [])
    .filter((j) => !j.deleted_at)
    .sort((a, b) => (b.client_updated_at ?? "").localeCompare(a.client_updated_at ?? ""));
  const [type, setType] = useState<JournalType>("MUHASABAH_MALAM");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [surah, setSurah] = useState(1);
  const [ayah, setAyah] = useState(1);
  const [err, setErr] = useState<string | null>(null);

  return (
    <div className="space-y-5">
      <PageHeader title="Jurnal" subtitle="Tadabbur, catatan kajian, dan muhasabah malam. Hanya Anda yang bisa membacanya." back="/amal" />
      <VaultGate what="Jurnal">
        <form
          className="space-y-2 rounded-3xl bg-white p-4 dark:bg-night-800"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const isMuhasabah = type === "MUHASABAH_MALAM";
              await saveJournal({
                entry_type: type,
                surah_number: type === "TADABBUR_AYAT" ? surah : null,
                ayah_number: type === "TADABBUR_AYAT" ? ayah : null,
                content: {
                  title: title || (isMuhasabah ? `Muhasabah ${new Date().toLocaleDateString("id-ID")}` : ""),
                  body,
                  ...(isMuhasabah ? { answers } : {}),
                },
              });
              setTitle("");
              setBody("");
              setAnswers({});
              setErr(null);
            } catch (e) {
              setErr(e instanceof Error ? e.message : String(e));
            }
          }}
        >
          <div className="flex gap-1">
            {TYPES.map((t) => (
              <button
                type="button"
                key={t.code}
                onClick={() => setType(t.code)}
                className={clsx("flex-1 rounded-xl px-2 py-1.5 text-xs", type === t.code ? "bg-sage-600 text-white" : "bg-stone-100 dark:bg-night-700")}
              >
                {t.label}
              </button>
            ))}
          </div>
          {type === "TADABBUR_AYAT" && (
            <div className="flex gap-2">
              <select value={surah} onChange={(e) => { setSurah(Number(e.target.value)); setAyah(1); }} className={inputCls} aria-label="Surah">
                {SURAH_NAMES.map((n, i) => (
                  <option key={n} value={i + 1}>{i + 1}. {n}</option>
                ))}
              </select>
              <input type="number" min={1} max={ayahCount(surah)} value={ayah} onChange={(e) => setAyah(Number(e.target.value))} className={inputCls + " w-24"} aria-label="Ayat" />
            </div>
          )}
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={type === "KAJIAN_NOTE" ? "Tema kajian / ustadz" : "Judul (opsional)"} className={inputCls} />
          {type === "MUHASABAH_MALAM" &&
            MUHASABAH_PROMPTS.map((p) => (
              <label key={p.key} className="block text-xs text-stone-500">
                {p.q}
                <textarea rows={2} className={inputCls + " mt-1"} value={answers[p.key] ?? ""} onChange={(e) => setAnswers({ ...answers, [p.key]: e.target.value })} />
              </label>
            ))}
          <textarea rows={type === "MUHASABAH_MALAM" ? 2 : 4} value={body} onChange={(e) => setBody(e.target.value)} placeholder={type === "MUHASABAH_MALAM" ? "Catatan lain…" : "Apa pelajaran yang Anda ambil?"} className={inputCls} />
          <button className="w-full rounded-xl bg-sage-600 py-2 text-sm text-white">Simpan terenkripsi</button>
          {err && <p className="text-sm text-red-600">{err}</p>}
        </form>
        <ul className="mt-4 space-y-2">
          {entries.map((j) => (
            <Entry key={`${j.id}-${j.sync_version}`} j={j} />
          ))}
        </ul>
      </VaultGate>
    </div>
  );
}
