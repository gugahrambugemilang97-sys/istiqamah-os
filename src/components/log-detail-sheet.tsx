"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Star, Trash2, X } from "lucide-react";
import clsx from "clsx";
import { EXECUTION_STATUSES, type ExecutionStatus, type IbadahLog } from "@/lib/types";
import { STATUS_LABELS } from "@/lib/fikih/ibadah-status";

/** Panel detail (progressive disclosure): hanya muncul lewat long-press. */
export function LogDetailSheet(props: {
  open: boolean;
  title: string;
  log?: IbadahLog;
  allowedStatuses?: ExecutionStatus[];
  onClose: () => void;
  onSave: (status: ExecutionStatus, khusyuk: number | null) => void;
  onDelete: () => void;
}) {
  const statuses = props.allowedStatuses ?? EXECUTION_STATUSES.filter((s) => s !== "UDZUR_EXEMPT");
  const current = props.log?.execution_status;
  const rating = props.log?.khusyuk_rating ?? null;

  return (
    <AnimatePresence>
      {props.open && (
        <>
          <motion.div
            className="fixed inset-0 z-40 bg-black/30"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={props.onClose}
          />
          <motion.div
            role="dialog"
            aria-label={`Detail ${props.title}`}
            className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-md rounded-t-3xl bg-white p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] shadow-xl dark:bg-night-800"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 320 }}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">{props.title}</h2>
              <button onClick={props.onClose} aria-label="Tutup" className="rounded-full p-1 text-stone-400">
                <X size={20} />
              </button>
            </div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-stone-400">Status</p>
            <div className="mb-5 grid grid-cols-3 gap-2">
              {statuses.map((s) => (
                <button
                  key={s}
                  onClick={() => props.onSave(s, rating)}
                  className={clsx(
                    "rounded-xl border px-2 py-2 text-sm",
                    current === s
                      ? "border-sage-600 bg-sage-600 text-white"
                      : "border-stone-200 dark:border-night-700",
                  )}
                >
                  {STATUS_LABELS[s]}
                </button>
              ))}
            </div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-stone-400">Khusyuk</p>
            <div className="mb-5 flex gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  aria-label={`Khusyuk ${n}`}
                  disabled={!current}
                  onClick={() => current && props.onSave(current, rating === n ? null : n)}
                  className="disabled:opacity-30"
                >
                  <Star
                    size={28}
                    className={clsx(rating && n <= rating ? "fill-amber-400 text-amber-400" : "text-stone-300")}
                  />
                </button>
              ))}
            </div>
            {props.log && (
              <button onClick={props.onDelete} className="flex items-center gap-2 text-sm text-red-600">
                <Trash2 size={16} /> Hapus catatan
              </button>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
