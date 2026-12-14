"use client";
import { useEffect, useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { getDb } from "@/lib/db/schema";
import { DEFAULT_SETTINGS, LOCAL_USER_ID } from "@/lib/db/repo";
import { ensureSeedHabits } from "@/lib/habits/seed";
import { computePrayerSchedule } from "@/lib/fikih/prayer-times";
import { resolveContext } from "@/lib/fikih/context-engine";
import { computeIstiqamahIndex } from "@/lib/fikih/istiqamah-index";
import { hijriKey, toHijri } from "@/lib/fikih/hijri";
import { addDays, lastNDays, toDateKey } from "@/lib/dates";
import { useNow } from "./use-now";

/** Status aplikasi turunan dari IndexedDB (reaktif via liveQuery). */
export function useIstiqamah() {
  const now = useNow();
  const today = toDateKey(now);

  useEffect(() => {
    void ensureSeedHabits();
  }, []);

  const settings =
    useLiveQuery(() => getDb().user_fikih_settings.get(LOCAL_USER_ID), []) ?? DEFAULT_SETTINGS;
  const habits = useLiveQuery(() => getDb().habit_definitions.toArray(), []) ?? [];
  const windowStart = addDays(today, -29);
  const logs =
    useLiveQuery(
      () => getDb().ibadah_logs.where("log_date").between(windowStart, today, true, true).toArray(),
      [windowStart, today],
    ) ?? [];
  const udzurCycles = useLiveQuery(() => getDb().udzur_cycles.toArray(), []) ?? [];
  const safarSessions = useLiveQuery(() => getDb().safar_sessions.toArray(), []) ?? [];
  const firstLog = useLiveQuery(() => getDb().ibadah_logs.orderBy("log_date").first(), []);
  const outboxCount = useLiveQuery(() => getDb().outbox.count(), []) ?? 0;

  const coords = {
    latitude: settings.local_latitude ?? DEFAULT_SETTINGS.local_latitude!,
    longitude: settings.local_longitude ?? DEFAULT_SETTINGS.local_longitude!,
  };
  const prayerSettings = {
    method: settings.calculation_method,
    madhab: settings.madhab_asr,
    ihtiyath: settings.ihtiyath_minutes,
  };

  const schedule = useMemo(
    () => computePrayerSchedule(new Date(`${today}T12:00:00`), coords, prayerSettings),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [today, coords.latitude, coords.longitude, JSON.stringify(prayerSettings)],
  );

  const activeUdzur = udzurCycles.find(
    (c) => !c.deleted_at && c.cycle_type !== "ISTIHADHAH" && c.start_date <= today && (!c.end_date || c.end_date >= today),
  );
  const activeSafar = safarSessions.find((s) => s.is_active === 1);

  const context = resolveContext({
    now,
    schedule,
    udzurActive: !!activeUdzur,
    safarActive: !!activeSafar,
    hijriOffset: settings.hijri_offset,
    autoDarkMode: settings.auto_dark_mode_maghrib,
  });

  const hijri = toHijri(today, settings.hijri_offset);

  const index = useMemo(
    () =>
      computeIstiqamahIndex({
        habits,
        logs,
        today,
        trackingStart: firstLog?.log_date ?? today,
        udzurRanges: udzurCycles
          .filter((c) => !c.deleted_at && c.cycle_type !== "ISTIHADHAH")
          .map((c) => ({ start: c.start_date, end: c.end_date })),
        safarRanges: safarSessions.map((s) => ({
          start: toDateKey(new Date(s.started_at)),
          end: s.ended_at ? toDateKey(new Date(s.ended_at)) : null,
        })),
      }),
    [habits, logs, today, udzurCycles, safarSessions, firstLog?.log_date],
  );

  const todayLogs = logs.filter((l) => l.log_date === today && !l.deleted_at && !l.family_profile_id);

  return {
    now,
    today,
    days30: lastNDays(today, 30),
    settings,
    habits,
    logs,
    todayLogs,
    schedule,
    context,
    hijri,
    hijriKey: hijriKey(hijri),
    index,
    coords,
    activeUdzur,
    activeSafar,
    outboxCount,
  };
}
