"use client";
import { useCallback, useEffect, useReducer, useRef } from "react";
import { motion } from "framer-motion";
import { RotateCcw, Undo2 } from "lucide-react";
import clsx from "clsx";
import { PageHeader } from "@/components/page-header";
import { useApp } from "@/components/app-provider";
import { DHIKR_PRESETS, initialTasbih, presetOf, tasbihReducer, type TasbihAction, type TasbihState } from "@/lib/ibadah/tasbih";
import { upsertIbadahLog } from "@/lib/db/repo";

type Box = { state: TasbihState; event?: string; seq: number };
const reducer = (b: Box, a: TasbihAction): Box => {
  const r = tasbihReducer(b.state, a);
  return { state: r.state, event: r.event, seq: b.seq + 1 };
};

export default function TasbihPage() {
  const app = useApp();
  const [box, dispatch] = useReducer(reducer, undefined, (): Box => ({ state: initialTasbih(), seq: 0 }));
  const s = box.state;
  const preset = presetOf(s.presetCode);
  const loggedRef = useRef(false);

  const tap = useCallback(() => dispatch({ type: "TAP" }), []);

  // Haptic: ketukan ringan, getaran panjang saat target tercapai
  useEffect(() => {
    if (!box.event) return;
    if (box.event === "TICK") navigator.vibrate?.(6);
    else navigator.vibrate?.([30, 40, 30]);
  }, [box.seq, box.event]);

  // Istighfar 100× tercatat otomatis ke habit ISTIGHFAR
  useEffect(() => {
    if (box.event === "TARGET_REACHED" && s.presetCode === "ISTIGHFAR" && !loggedRef.current) {
      const h = app.habits.find((x) => x.code === "ISTIGHFAR");
      if (h) {
        loggedRef.current = true;
        void upsertIbadahLog({ habit: h, log_date: app.today, hijri_date: app.hijriKey, execution_status: "MUNFARID", numeric_value: s.count });
      }
    }
  }, [box.seq, box.event, s.presetCode, s.count, app]);

  // Tombol spasi / Enter sebagai penghitung
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.code === "Space" || e.code === "Enter") && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        tap();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tap]);

  const progress = Math.min(1, s.count / s.target);
  const r = 110;
  const c = 2 * Math.PI * r;

  return (
    <div className="space-y-4">
      <PageHeader title="Tasbih digital" back="/amal" />
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
        <button
          onClick={() => dispatch({ type: "START_SEQUENCE" })}
          className={clsx("shrink-0 rounded-full border px-3 py-1.5 text-sm", s.sequence ? "border-sage-600 bg-sage-600 text-white" : "border-stone-200 bg-white dark:border-night-700 dark:bg-night-800")}
        >
          Setelah shalat 33·33·34
        </button>
        {DHIKR_PRESETS.map((p) => (
          <button
            key={p.code}
            onClick={() => dispatch({ type: "SELECT", code: p.code })}
            className={clsx(
              "shrink-0 rounded-full border px-3 py-1.5 text-sm",
              !s.sequence && s.presetCode === p.code ? "border-sage-600 bg-sage-600 text-white" : "border-stone-200 bg-white dark:border-night-700 dark:bg-night-800",
            )}
          >
            {p.latin}
          </button>
        ))}
      </div>

      <motion.button
        type="button"
        onClick={tap}
        whileTap={{ scale: 0.97 }}
        aria-label={`Ketuk untuk menghitung ${preset.latin}. Hitungan ${s.count} dari ${s.target}`}
        className="no-select relative mx-auto flex aspect-square w-full max-w-[320px] items-center justify-center rounded-full"
      >
        <svg viewBox="0 0 240 240" className="absolute inset-0 -rotate-90">
          <circle cx="120" cy="120" r={r} className="fill-white stroke-sage-100 dark:fill-night-800 dark:stroke-night-700" strokeWidth="10" />
          <circle cx="120" cy="120" r={r} className="fill-none stroke-sage-600 transition-all duration-150" strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - progress)} />
        </svg>
        <div className="relative text-center">
          <div dir="rtl" lang="ar" className="text-2xl leading-relaxed">{preset.arabic}</div>
          <div className="text-6xl font-semibold tabular-nums">{s.count}</div>
          <div className="text-sm text-stone-400">dari {s.target}</div>
        </div>
      </motion.button>

      <p className="text-center text-sm text-stone-500">
        <span className="font-medium">{preset.latin}</span> · {preset.meaning}
      </p>
      {box.event === "SEQUENCE_DONE" && <p className="text-center text-sm text-sage-700 dark:text-sage-100">Tasbih, tahmid, dan takbir selesai. Barakallahu fiik.</p>}

      <div className="flex justify-center gap-3">
        <button onClick={() => dispatch({ type: "UNDO" })} className="flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-2 text-sm dark:border-night-700">
          <Undo2 size={15} /> Batal 1
        </button>
        <button onClick={() => dispatch({ type: "RESET" })} className="flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-2 text-sm dark:border-night-700">
          <RotateCcw size={15} /> Ulang
        </button>
      </div>
      <p className="text-center text-xs text-stone-400">Total sesi ini: {s.total}. Di komputer, tekan spasi untuk menghitung.</p>
    </div>
  );
}
