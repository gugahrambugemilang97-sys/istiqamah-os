"use client";
import { useEffect, useState } from "react";

/** Jam yang berdetak (default 30 detik) agar mode konteks berganti otomatis. */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
