"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useIstiqamah } from "@/hooks/use-istiqamah";
import { cachedAccount, sendHalaqahSignals, syncNow } from "@/lib/sync/cloud";
import { keyring } from "@/lib/crypto/e2ee";

type AppState = ReturnType<typeof useIstiqamah>;
const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp di luar AppProvider");
  return v;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const state = useIstiqamah();
  // Data hidup di IndexedDB & jam perangkat: render hanya di klien agar tidak
  // terjadi hydration mismatch dengan HTML statis hasil build.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Auto dark mode Maghrib → Subuh (dapat dimatikan di pengaturan)
  useEffect(() => {
    document.documentElement.classList.toggle("dark", state.context.isNightTheme);
  }, [state.context.isNightTheme]);

  // Mode ramah lansia & service worker
  useEffect(() => {
    document.documentElement.classList.toggle("elder", localStorage.getItem("elder-mode") === "1");
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  // Sinkronisasi cloud terenkripsi: berjalan bila sudah masuk akun & kunci privasi terbuka.
  // Data tetap lokal-dulu; gagal jaringan hanya menunda (outbox + backoff).
  const doneFardhu = state.todayLogs
    .filter((l) => l.execution_status !== "MISSED" && l.execution_status !== "UDZUR_EXEMPT")
    .map((l) => state.habits.find((h) => h.id === l.habit_id))
    .filter((h) => h?.category === "FARDHU" && h.anchor_prayer)
    .map((h) => h!.anchor_prayer as string)
    .sort()
    .join(",");
  useEffect(() => {
    const run = () => {
      if (!navigator.onLine || !cachedAccount()) return;
      // Sinyal Halaqah hanya berisi "shalat X sudah" dan tidak butuh kunci privasi
      void sendHalaqahSignals(state.today, doneFardhu ? doneFardhu.split(",") : []).catch(() => {});
      if (keyring.get()) void syncNow().catch(() => {});
    };
    run();
    const id = setInterval(run, 60_000);
    window.addEventListener("online", run);
    return () => {
      clearInterval(id);
      window.removeEventListener("online", run);
    };
  }, [state.today, doneFardhu]);

  if (!mounted) {
    return (
      <div className="flex min-h-[60dvh] items-center justify-center text-sm text-stone-400" aria-busy="true">
        Memuat Istiqamah OS…
      </div>
    );
  }
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}
