"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useIstiqamah } from "@/hooks/use-istiqamah";
import { flushOutbox, httpTransport } from "@/lib/sync/outbox";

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

  // Delta sync: kirim outbox saat online, berkala tiap 60 detik.
  // Fase 1 belum punya backend persisten, jadi pengiriman hanya aktif bila
  // NEXT_PUBLIC_SYNC_ENABLED=1; tanpa itu outbox tetap tersimpan di perangkat.
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SYNC_ENABLED !== "1") return;
    const run = () => {
      if (navigator.onLine) void flushOutbox(httpTransport).catch(() => {});
    };
    run();
    const id = setInterval(run, 60_000);
    window.addEventListener("online", run);
    return () => {
      clearInterval(id);
      window.removeEventListener("online", run);
    };
  }, []);

  if (!mounted) {
    return (
      <div className="flex min-h-[60dvh] items-center justify-center text-sm text-stone-400" aria-busy="true">
        Memuat Istiqamah OS…
      </div>
    );
  }
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}
