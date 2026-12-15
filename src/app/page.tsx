"use client";
import { useState } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { getDb } from "@/lib/db/schema";
import { isDue } from "@/lib/quran/srs";
import { BookOpenText, Compass, Droplets, Luggage, NotebookPen, Sparkles, UtensilsCrossed } from "lucide-react";
import clsx from "clsx";
import { useApp } from "@/components/app-provider";
import { PrayerCard } from "@/components/prayer-card";
import { LogDetailSheet } from "@/components/log-detail-sheet";
import { IndexRing } from "@/components/index-ring";
import { FARDHU_PRAYERS, type ExecutionStatus, type FardhuPrayer, type HabitDefinition } from "@/lib/types";
import { currentPrayer, nextPrayer, PRAYER_LABELS, qiblaDirection } from "@/lib/fikih/prayer-times";
import { defaultStatusForTap } from "@/lib/fikih/ibadah-status";
import { formatHijri } from "@/lib/fikih/hijri";
import { deleteIbadahLog, upsertIbadahLog } from "@/lib/db/repo";
import { formatTime } from "@/lib/dates";

export default function TodayPage() {
  const app = useApp();
  const { schedule, context, now, todayLogs, habits } = app;
  const [sheet, setSheet] = useState<HabitDefinition | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const habitByCode = (code: string) => habits.find((h) => h.code === code);
  const fardhuHabit = (p: FardhuPrayer) => habits.find((h) => h.category === "FARDHU" && h.anchor_prayer === p);
  const logFor = (h?: HabitDefinition) => (h ? todayLogs.find((l) => l.habit_id === h.id) : undefined);

  const save = (h: HabitDefinition, status: ExecutionStatus, khusyuk: number | null = null) =>
    upsertIbadahLog({
      habit: h,
      log_date: app.today,
      hijri_date: app.hijriKey,
      execution_status: status,
      khusyuk_rating: khusyuk,
    });

  const tapPrayer = async (p: FardhuPrayer) => {
    const h = fardhuHabit(p);
    if (!h) return;
    if (logFor(h)) return setSheet(h); // sudah dicatat: buka detail, jangan batalkan tanpa sengaja
    const r = defaultStatusForTap(p, schedule, now, { safarActive: context.showSafarShortcuts });
    if (!r.ok) return flash(`Waktu ${PRAYER_LABELS[p]} belum masuk`);
    await save(h, r.status);
  };

  const jamak = async (pair: [FardhuPrayer, FardhuPrayer]) => {
    for (const p of pair) {
      const h = fardhuHabit(p);
      if (h) await save(h, "JAMAK_QASHAR");
    }
    flash(`Jamak ${PRAYER_LABELS[pair[0]]} & ${PRAYER_LABELS[pair[1]]} tercatat`);
  };

  const toggleHabit = async (h?: HabitDefinition) => {
    if (!h) return;
    const l = logFor(h);
    if (l) await deleteIbadahLog(l);
    else await save(h, "MUNFARID");
  };

  const cur = currentPrayer(schedule, now);
  const next = nextPrayer(schedule, now);
  const minsToNext = next ? Math.max(0, Math.round((next.at.getTime() - now.getTime()) / 60000)) : null;

  const customCodes = habits.filter((h) => h.category === "CUSTOM" && h.user_id && h.is_active && !h.deleted_at).map((h) => h.code);
  const sunnahCodes = context.mode === "UDZUR" ? customCodes : ["QABLIYAH_FAJR", "DHUHA", "WITIR", "DZIKIR_PAGI", "DZIKIR_PETANG", "SEDEKAH", ...customCodes];
  const tahfidzCards = useLiveQuery(() => getDb().tahfidz_srs_cards.toArray(), []) ?? [];
  const murajaahDue = tahfidzCards.filter((c) => !c.deleted_at && isDue(c, now)).length;
  const afterIsha = now.getTime() >= schedule.isha.getTime();

  return (
    <div className="space-y-5">
      <header className="pt-2">
        <p className="text-sm text-stone-500 dark:text-stone-400">
          {new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long" }).format(now)} ·{" "}
          {formatHijri(app.hijri)}
        </p>
        <h1 className="mt-1 text-2xl font-semibold">
          {next ? (
            <>
              {PRAYER_LABELS[next.prayer]} {formatTime(next.at)}
              <span className="ml-2 text-base font-normal text-stone-400">
                {minsToNext! >= 60 ? `${Math.floor(minsToNext! / 60)} j ${minsToNext! % 60} m lagi` : `${minsToNext} m lagi`}
              </span>
            </>
          ) : (
            "Istirahatlah, esok Subuh menanti"
          )}
        </h1>
        <p className="text-xs text-stone-400">{app.settings.local_city_label ?? "Lokasi lokal"} · dihitung di perangkat</p>
      </header>

      {context.mode !== "NORMAL" && (
        <div
          className={clsx(
            "flex items-center gap-3 rounded-2xl px-4 py-3 text-sm",
            context.mode === "UDZUR"
              ? "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
              : "bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200",
          )}
        >
          {context.mode === "UDZUR" ? <Droplets size={18} /> : <Luggage size={18} />}
          {context.mode === "UDZUR"
            ? "Mode udzur aktif. Target shalat & tilawah mushaf dijeda tanpa mengurangi indeks Anda."
            : `Mode safar (${app.activeSafar?.distance_km ?? "?"} km). Rukhsah jamak/qashar & target sunnah dilonggarkan.`}
        </div>
      )}

      <IndexRing index={app.index} />

      {context.momentum.length > 0 && (
        <section className="space-y-2">
          {context.momentum.map((m) => (
            <div key={m.code} className="flex items-start gap-3 rounded-2xl bg-amber-50 px-4 py-3 dark:bg-amber-950/30">
              <Sparkles size={18} className="mt-0.5 text-amber-600" />
              <div>
                <div className="text-sm font-semibold text-amber-900 dark:text-amber-200">{m.title}</div>
                <div className="text-xs text-amber-800/80 dark:text-amber-200/70">{m.hint}</div>
              </div>
            </div>
          ))}
        </section>
      )}

      {(murajaahDue > 0 || afterIsha) && (
        <section className="grid gap-2">
          {murajaahDue > 0 && (
            <Link href="/amal/tahfidz" className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 text-sm dark:bg-night-800">
              <BookOpenText size={18} className="text-sage-600" />
              {murajaahDue} hafalan jatuh tempo muraja&apos;ah
            </Link>
          )}
          {afterIsha && (
            <Link href="/amal/jurnal" className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 text-sm dark:bg-night-800">
              <NotebookPen size={18} className="text-sage-600" />
              Muhasabah sebelum tidur (terenkripsi)
            </Link>
          )}
        </section>
      )}

      {context.fastingToday.length > 0 && (
        <div className="flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-sm dark:bg-night-800">
          <UtensilsCrossed size={16} className={context.fastingToday[0].kind === "HARAM" ? "text-red-500" : "text-sage-600"} />
          {context.fastingToday.map((f) => f.label).join(" · ")}
        </div>
      )}

      {context.showFardhuCards ? (
        <section className="space-y-2" aria-label="Shalat fardhu">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-400">Shalat 5 waktu</h2>
            <span className="text-xs text-stone-400">ketuk = catat · tahan = detail</span>
          </div>
          {FARDHU_PRAYERS.map((p) => (
            <PrayerCard
              key={p}
              prayer={p}
              time={schedule[p]}
              log={logFor(fardhuHabit(p))}
              isCurrent={cur === p}
              isFuture={schedule[p].getTime() > now.getTime()}
              onTap={() => void tapPrayer(p)}
              onLongPress={() => {
                const h = fardhuHabit(p);
                if (h) setSheet(h);
              }}
            />
          ))}
        </section>
      ) : (
        <section className="space-y-2" aria-label="Amal pengganti">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-400">Amal yang tetap bernilai penuh</h2>
          {context.substituteAmal.map((s) => {
            const map: Record<string, string> = { DZIKIR: "DZIKIR_PAGI", ISTIGHFAR: "ISTIGHFAR", SEDEKAH: "SEDEKAH", KAJIAN: "KAJIAN" };
            const h = map[s.code] ? habitByCode(map[s.code]) : undefined;
            const done = !!logFor(h);
            return (
              <button
                key={s.code}
                onClick={() => void toggleHabit(h)}
                disabled={!h}
                className={clsx(
                  "w-full rounded-2xl border px-4 py-3 text-left",
                  done ? "border-sage-500/30 bg-sage-100 dark:bg-sage-700/40" : "border-stone-200 bg-white dark:border-night-700 dark:bg-night-800",
                )}
              >
                <div className="font-medium">{s.title}</div>
                <div className="text-xs text-stone-500">{s.hint}</div>
              </button>
            );
          })}
        </section>
      )}

      {context.showSafarShortcuts && (
        <section className="space-y-2 rounded-3xl bg-white p-4 dark:bg-night-800">
          <h2 className="text-sm font-semibold">Pintasan safar</h2>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => void jamak(["dhuhr", "asr"])} className="rounded-xl bg-sky-50 px-3 py-2 text-sm dark:bg-sky-950/40">
              Jamak Dzuhur + Ashar
            </button>
            <button onClick={() => void jamak(["maghrib", "isha"])} className="rounded-xl bg-sky-50 px-3 py-2 text-sm dark:bg-sky-950/40">
              Jamak Maghrib + Isya
            </button>
          </div>
          <div className="flex items-center gap-3 pt-1 text-sm text-stone-600 dark:text-stone-300">
            <Compass
              size={28}
              className="text-sage-600 transition-transform"
              style={{ transform: `rotate(${qiblaDirection(app.coords) - 45}deg)` }}
            />
            Kiblat {qiblaDirection(app.coords).toFixed(1)}° dari utara sejati
          </div>
        </section>
      )}

      {sunnahCodes.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-stone-400">
            Sunnah, dzikir & habit {context.relaxSunnahTargets && <span className="normal-case">(dilonggarkan saat safar)</span>}
          </h2>
          <div className="flex flex-wrap gap-2">
            {sunnahCodes.map((code) => {
              const h = habitByCode(code);
              if (!h) return null;
              const done = !!logFor(h);
              return (
                <button
                  key={code}
                  onClick={() => void toggleHabit(h)}
                  className={clsx(
                    "rounded-full border px-3.5 py-1.5 text-sm",
                    done ? "border-sage-600 bg-sage-600 text-white" : "border-stone-200 bg-white dark:border-night-700 dark:bg-night-800",
                  )}
                >
                  {h.title}
                </button>
              );
            })}
          </div>
        </section>
      )}

      <LogDetailSheet
        open={!!sheet}
        title={sheet?.title ?? ""}
        log={logFor(sheet ?? undefined)}
        onClose={() => setSheet(null)}
        onSave={async (status, k) => {
          if (sheet) await save(sheet, status, k);
        }}
        onDelete={async () => {
          const l = logFor(sheet ?? undefined);
          if (l) await deleteIbadahLog(l);
          setSheet(null);
        }}
      />

      {toast && (
        <div role="status" className="fixed inset-x-0 bottom-24 z-50 mx-auto w-fit rounded-full bg-stone-900 px-4 py-2 text-sm text-white">
          {toast}
        </div>
      )}
    </div>
  );
}
