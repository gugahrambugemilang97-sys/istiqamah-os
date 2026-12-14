"use client";
import type { IndexResult } from "@/lib/fikih/istiqamah-index";
import clsx from "clsx";

export function IndexRing({ index }: { index: IndexResult }) {
  const pct = index.percent ?? 0;
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-4 rounded-3xl bg-white p-4 dark:bg-night-800">
      <svg viewBox="0 0 100 100" className="h-24 w-24 -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} className="fill-none stroke-sage-100 dark:stroke-night-700" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={r}
          className="fill-none stroke-sage-600 transition-all duration-700"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
        />
      </svg>
      <div className="flex-1">
        <div className="text-xs uppercase tracking-wide text-stone-400">Indeks Istiqamah · 30 hari</div>
        <div className="text-3xl font-semibold">{index.percent === null ? "–" : `${pct}%`}</div>
        <div className="mt-1 flex gap-[3px]" aria-label="Konsistensi 30 hari">
          {index.days.map((d) => {
            const ratio = d.target ? d.earned / d.target : -1;
            return (
              <span
                key={d.date}
                title={`${d.date}: ${d.target ? Math.round(ratio * 100) + "%" : "dikecualikan/belum"}`}
                className={clsx(
                  "h-3 flex-1 rounded-[2px]",
                  ratio < 0
                    ? "bg-stone-100 dark:bg-night-700"
                    : ratio >= 0.95
                      ? "bg-sage-600"
                      : ratio >= 0.6
                        ? "bg-sage-500/60"
                        : ratio > 0
                          ? "bg-sage-500/30"
                          : "bg-stone-200 dark:bg-stone-700",
                )}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
