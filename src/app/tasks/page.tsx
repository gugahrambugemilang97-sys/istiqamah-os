"use client";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { AlertTriangle, Check, Plus, Trash2 } from "lucide-react";
import clsx from "clsx";
import { useApp } from "@/components/app-provider";
import { getDb } from "@/lib/db/schema";
import { addTask, deleteTask, updateTask } from "@/lib/db/repo";
import { blockCapacityMinutes, buildBlocks, scheduleTasks } from "@/lib/productivity/anchor-blocks";
import { ANCHOR_BLOCKS, type AnchorBlock } from "@/lib/types";
import { formatTime } from "@/lib/dates";

export default function TasksPage() {
  const { schedule, today, now } = useApp();
  const tasks = useLiveQuery(() => getDb().prayer_anchored_tasks.where("task_date").equals(today).toArray(), [today]) ?? [];
  const blocks = buildBlocks(schedule);
  const scheduled = scheduleTasks(tasks, blocks);

  const [title, setTitle] = useState("");
  const [block, setBlock] = useState<AnchorBlock>("DHUHA_DHUHR");
  const [duration, setDuration] = useState(45);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await addTask({ title: title.trim(), task_date: today, anchor_block: block, offset_minutes: 15, duration_minutes: duration });
      setTitle("");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-5">
      <header className="pt-2">
        <h1 className="text-2xl font-semibold">Fokus hari ini</h1>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Shalat adalah jangkar tetap. Tugas dijadwalkan di antaranya dan bergeser otomatis mengikuti jadwal harian.
        </p>
      </header>

      <form onSubmit={submit} className="space-y-2 rounded-3xl bg-white p-4 dark:bg-night-800">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Tugas atau sesi deep work…"
          maxLength={200}
          className="w-full rounded-xl border border-stone-200 bg-transparent px-3 py-2 dark:border-night-700"
        />
        <div className="flex gap-2">
          <select
            value={block}
            onChange={(e) => setBlock(e.target.value as AnchorBlock)}
            className="min-w-0 flex-1 rounded-xl border border-stone-200 bg-transparent px-2 py-2 text-sm dark:border-night-700"
          >
            {blocks.map((b) => (
              <option key={b.block} value={b.block}>
                {b.label} ({formatTime(b.start)}–{formatTime(b.end)})
              </option>
            ))}
          </select>
          <select
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
            className="rounded-xl border border-stone-200 bg-transparent px-2 py-2 text-sm dark:border-night-700"
            aria-label="Durasi"
          >
            {[25, 45, 60, 90, 120].map((d) => (
              <option key={d} value={d}>
                {d} m
              </option>
            ))}
          </select>
          <button className="shrink-0 rounded-xl bg-sage-600 px-3 text-white" aria-label="Tambah">
            <Plus size={20} />
          </button>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
      </form>

      <ol className="space-y-3">
        {ANCHOR_BLOCKS.map((b) => {
          const w = blocks.find((x) => x.block === b)!;
          const items = scheduled.filter((s) => s.task.anchor_block === b);
          const active = now >= w.start && now < w.end;
          return (
            <li key={b} className={clsx("rounded-3xl border p-4", active ? "border-sage-500 bg-white dark:bg-night-800" : "border-stone-200 dark:border-night-700")}>
              <div className="flex items-baseline justify-between">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wide text-sage-600">{w.anchorLabel} {formatTime(w.start)}</span>
                  <h2 className="font-semibold">{w.label}</h2>
                </div>
                <span className="text-xs text-stone-400">{blockCapacityMinutes(w)} m kapasitas</span>
              </div>
              {items.length === 0 ? (
                <p className="mt-2 text-sm text-stone-400">Kosong</p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {items.map(({ task, start, end, overflowsBlock, overflowMinutes }) => (
                    <li key={task.id} className="flex items-center gap-3">
                      <button
                        onClick={() => void updateTask(task, { is_completed: !task.is_completed })}
                        aria-label={task.is_completed ? "Tandai belum selesai" : "Tandai selesai"}
                        className={clsx(
                          "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2",
                          task.is_completed ? "border-sage-600 bg-sage-600 text-white" : "border-stone-300",
                        )}
                      >
                        {task.is_completed && <Check size={14} strokeWidth={3} />}
                      </button>
                      <div className="flex-1">
                        <div className={clsx("text-sm", task.is_completed && "text-stone-400 line-through")}>{task.title}</div>
                        <div className="flex items-center gap-1 text-xs text-stone-400">
                          {formatTime(start)}–{formatTime(end)}
                          {overflowsBlock && (
                            <span className="ml-1 flex items-center gap-1 text-amber-600">
                              <AlertTriangle size={12} /> melewati waktu shalat {overflowMinutes} m
                            </span>
                          )}
                        </div>
                      </div>
                      <button onClick={() => void deleteTask(task)} aria-label="Hapus" className="text-stone-300 hover:text-red-500">
                        <Trash2 size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
