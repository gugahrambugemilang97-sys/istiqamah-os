"use client";
import { useRef } from "react";
import { motion } from "framer-motion";
import { Check, Clock } from "lucide-react";
import clsx from "clsx";
import type { FardhuPrayer, IbadahLog } from "@/lib/types";
import { PRAYER_LABELS } from "@/lib/fikih/prayer-times";
import { STATUS_LABELS } from "@/lib/fikih/ibadah-status";
import { formatTime } from "@/lib/dates";

const LONG_PRESS_MS = 450;

export function PrayerCard(props: {
  prayer: FardhuPrayer;
  time: Date;
  log?: IbadahLog;
  isCurrent: boolean;
  isFuture: boolean;
  onTap: () => void;
  onLongPress: () => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longFired = useRef(false);
  const done = props.log && props.log.execution_status !== "MISSED";

  const start = () => {
    longFired.current = false;
    timer.current = setTimeout(() => {
      longFired.current = true;
      navigator.vibrate?.(15);
      props.onLongPress();
    }, LONG_PRESS_MS);
  };
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const click = () => {
    if (longFired.current) return;
    navigator.vibrate?.(8);
    props.onTap();
  };

  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.97 }}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onClick={click}
      onContextMenu={(e) => {
        e.preventDefault();
        cancel();
        longFired.current = true;
        props.onLongPress();
      }}
      aria-label={`${PRAYER_LABELS[props.prayer]} ${formatTime(props.time)}${done ? ", sudah dicatat" : ""}. Ketuk untuk mencatat, tekan lama untuk detail.`}
      className={clsx(
        "no-select flex w-full items-center justify-between rounded-2xl border px-4 py-3.5 text-left transition-colors",
        done
          ? "border-sage-500/30 bg-sage-100 dark:border-sage-500/40 dark:bg-sage-700/40"
          : props.isCurrent
            ? "border-sage-500 bg-white shadow-sm dark:bg-night-800"
            : "border-stone-200 bg-white dark:border-night-700 dark:bg-night-800",
        props.isFuture && !done && "opacity-60",
      )}
    >
      <div>
        <div className="text-base font-semibold">{PRAYER_LABELS[props.prayer]}</div>
        <div className="flex items-center gap-1 text-sm text-stone-500 dark:text-stone-400">
          <Clock size={13} /> {formatTime(props.time)}
          {props.log && (
            <span className="ml-2 rounded-full bg-white/70 px-2 py-0.5 text-xs text-sage-700 dark:bg-night-900/60 dark:text-sage-100">
              {STATUS_LABELS[props.log.execution_status]}
              {props.log.khusyuk_rating ? ` · ${"★".repeat(props.log.khusyuk_rating)}` : ""}
            </span>
          )}
        </div>
      </div>
      <span
        className={clsx(
          "flex h-9 w-9 items-center justify-center rounded-full border-2",
          done ? "border-sage-600 bg-sage-600 text-white" : "border-stone-300 dark:border-stone-600",
        )}
      >
        {done && <Check size={18} strokeWidth={3} />}
      </span>
    </motion.button>
  );
}
