"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Lock, LockOpen, MapPin } from "lucide-react";
import { useApp } from "@/components/app-provider";
import { getDb } from "@/lib/db/schema";
import { endSafar, endUdzur, readUdzurNote, saveSettings, startSafar, startUdzur } from "@/lib/db/repo";
import { createVault, keyring, unlockVault } from "@/lib/crypto/e2ee";
import { METHOD_LABELS, PRAYER_LABELS } from "@/lib/fikih/prayer-times";
import { detectSafar } from "@/lib/fikih/safar";
import { CALCULATION_METHODS, FARDHU_PRAYERS, type CalculationMethodCode, type UdzurCycle } from "@/lib/types";

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-3xl bg-white p-4 dark:bg-night-800">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}
const inputCls = "w-full rounded-xl border border-stone-200 bg-transparent px-3 py-2 text-sm dark:border-night-700";
const btn = "rounded-xl bg-sage-600 px-3 py-2 text-sm text-white disabled:opacity-40";
const btnGhost = "rounded-xl border border-stone-200 px-3 py-2 text-sm dark:border-night-700";

export default function SettingsPage() {
  const { settings, today, activeUdzur, activeSafar, outboxCount, coords } = useApp();
  const vault = useLiveQuery(() => getDb().vault.get("vault"), []);
  const [msg, setMsg] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [elder, setElder] = useState(false);
  const [lat, setLat] = useState(String(coords.latitude));
  const [lng, setLng] = useState(String(coords.longitude));
  const [city, setCity] = useState(settings.local_city_label ?? "");

  useEffect(() => {
    setUnlocked(!!keyring.get());
    setElder(localStorage.getItem("elder-mode") === "1");
  }, []);
  useEffect(() => {
    setLat(String(coords.latitude));
    setLng(String(coords.longitude));
    setCity(settings.local_city_label ?? "");
  }, [coords.latitude, coords.longitude, settings.local_city_label]);
  useEffect(() => {
    if (activeUdzur && unlocked) void readUdzurNote(activeUdzur as UdzurCycle).then(setSavedNote).catch(() => setSavedNote(null));
  }, [activeUdzur, unlocked]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) setMsg(ok);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const getPosition = () =>
    new Promise<GeolocationPosition>((res, rej) =>
      navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: false, timeout: 15000 }),
    );

  return (
    <div className="space-y-4">
      <header className="pt-2">
        <h1 className="text-2xl font-semibold">Pengaturan</h1>
        {msg && <p className="mt-1 text-sm text-sage-700 dark:text-sage-100">{msg}</p>}
      </header>

      <Card title="Lokasi (tersimpan hanya di perangkat)">
        <div className="grid grid-cols-2 gap-2">
          <input className={inputCls} value={lat} onChange={(e) => setLat(e.target.value)} inputMode="decimal" aria-label="Lintang" />
          <input className={inputCls} value={lng} onChange={(e) => setLng(e.target.value)} inputMode="decimal" aria-label="Bujur" />
        </div>
        <input className={inputCls} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Nama kota" />
        <div className="flex gap-2">
          <button
            className={btn}
            disabled={busy}
            onClick={() =>
              run(async () => {
                const la = Number(lat), lo = Number(lng);
                if (!(la >= -90 && la <= 90 && lo >= -180 && lo <= 180)) throw new Error("Koordinat tidak valid");
                await saveSettings({ local_latitude: la, local_longitude: lo, local_city_label: city || undefined });
              }, "Lokasi disimpan")
            }
          >
            Simpan
          </button>
          <button
            className={btnGhost + " flex items-center gap-1"}
            disabled={busy}
            onClick={() =>
              run(async () => {
                const p = await getPosition();
                setLat(p.coords.latitude.toFixed(4));
                setLng(p.coords.longitude.toFixed(4));
              }, "Lokasi GPS terbaca. Tekan Simpan untuk menjadikannya lokasi rumah.")
            }
          >
            <MapPin size={14} /> Pakai GPS
          </button>
        </div>
      </Card>

      <Card title="Fikih & perhitungan">
        <label className="block text-sm">
          Metode
          <select
            className={inputCls}
            value={settings.calculation_method}
            onChange={(e) => run(() => saveSettings({ calculation_method: e.target.value as CalculationMethodCode }))}
          >
            {CALCULATION_METHODS.map((m) => (
              <option key={m} value={m}>
                {METHOD_LABELS[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Madzhab Ashar
          <select
            className={inputCls}
            value={settings.madhab_asr}
            onChange={(e) => run(() => saveSettings({ madhab_asr: e.target.value as "SHAFI" | "HANAFI" }))}
          >
            <option value="SHAFI">Syafi&apos;i / jumhur (bayangan 1×)</option>
            <option value="HANAFI">Hanafi (bayangan 2×)</option>
          </select>
        </label>
        <div>
          <p className="mb-1 text-sm">Ihtiyath (menit)</p>
          <div className="grid grid-cols-5 gap-1">
            {FARDHU_PRAYERS.map((p) => (
              <label key={p} className="text-center text-xs">
                {PRAYER_LABELS[p]}
                <input
                  type="number"
                  min={0}
                  max={10}
                  className={inputCls + " text-center"}
                  value={settings.ihtiyath_minutes[p]}
                  onChange={(e) =>
                    run(() =>
                      saveSettings({
                        ihtiyath_minutes: { ...settings.ihtiyath_minutes, [p]: Math.max(0, Math.min(10, Number(e.target.value) || 0)) },
                      }),
                    )
                  }
                />
              </label>
            ))}
          </div>
        </div>
        <label className="block text-sm">
          Koreksi tanggal Hijriah: {settings.hijri_offset > 0 ? "+" : ""}
          {settings.hijri_offset} hari
          <input
            type="range"
            min={-2}
            max={2}
            step={1}
            className="w-full accent-sage-600"
            value={settings.hijri_offset}
            onChange={(e) => run(() => saveSettings({ hijri_offset: Number(e.target.value) }))}
          />
        </label>
      </Card>

      <Card title="Tampilan">
        <label className="flex items-center justify-between text-sm">
          Mode gelap otomatis (Maghrib → Subuh)
          <input
            type="checkbox"
            className="h-5 w-5 accent-sage-600"
            checked={settings.auto_dark_mode_maghrib}
            onChange={(e) => run(() => saveSettings({ auto_dark_mode_maghrib: e.target.checked }))}
          />
        </label>
        <label className="flex items-center justify-between text-sm">
          Ramah lansia (huruf besar, kontras tinggi)
          <input
            type="checkbox"
            className="h-5 w-5 accent-sage-600"
            checked={elder}
            onChange={(e) => {
              setElder(e.target.checked);
              localStorage.setItem("elder-mode", e.target.checked ? "1" : "0");
              document.documentElement.classList.toggle("elder", e.target.checked);
            }}
          />
        </label>
      </Card>

      <Card title="Safar">
        <p className="text-xs text-stone-500">
          Asumsi: jarak ≥ {settings.safar_threshold_km} km dari lokasi rumah (pendapat yang umum dipakai di Indonesia). Ini alat
          bantu, bukan fatwa.
        </p>
        {activeSafar ? (
          <button className={btnGhost} onClick={() => run(() => endSafar(activeSafar), "Safar diakhiri")}>
            Akhiri safar ({activeSafar.distance_km} km)
          </button>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button
              className={btn}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const p = await getPosition();
                  const r = detectSafar(coords, { latitude: p.coords.latitude, longitude: p.coords.longitude }, settings.safar_threshold_km);
                  if (!r.isSafar) throw new Error(`Jarak dari rumah ${r.distanceKm} km: belum termasuk safar`);
                  await startSafar({ distance_km: r.distanceKm, origin_city: settings.local_city_label });
                }, "Mode safar aktif")
              }
            >
              Deteksi dari GPS
            </button>
            <button className={btnGhost} onClick={() => run(() => startSafar({ distance_km: settings.safar_threshold_km }), "Mode safar aktif (manual)")}>
              Aktifkan manual
            </button>
          </div>
        )}
      </Card>

      <Card title="Udzur syar'i (haid/nifas)">
        {activeUdzur ? (
          <div className="space-y-2 text-sm">
            <p>
              Aktif sejak {activeUdzur.start_date} ({activeUdzur.cycle_type})
            </p>
            {savedNote && <p className="rounded-xl bg-stone-50 p-2 text-xs dark:bg-night-700">🔒 {savedNote}</p>}
            <button className={btnGhost} onClick={() => run(() => endUdzur(activeUdzur as UdzurCycle, today), "Udzur selesai")}>
              Tandai selesai hari ini
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <textarea
              className={inputCls}
              rows={2}
              placeholder={unlocked ? "Catatan pribadi (dienkripsi E2EE, opsional)" : "Buka kunci privasi untuk menambah catatan terenkripsi"}
              disabled={!unlocked}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex gap-2">
              <button className={btn} onClick={() => run(async () => { await startUdzur("HAID", today, note || undefined); setNote(""); }, "Mode udzur aktif")}>
                Mulai haid
              </button>
              <button className={btnGhost} onClick={() => run(async () => { await startUdzur("NIFAS", today, note || undefined); setNote(""); }, "Mode udzur aktif")}>
                Mulai nifas
              </button>
            </div>
          </div>
        )}
      </Card>

      <Card title="Kunci privasi (E2EE)">
        <p className="text-xs text-stone-500">
          Catatan sensitif dienkripsi AES-256-GCM di perangkat dengan kunci dari passphrase Anda (PBKDF2-SHA256, 600.000 iterasi).
          Passphrase tidak pernah disimpan atau dikirim. Jika lupa, data terenkripsi tidak dapat dipulihkan.
        </p>
        {unlocked ? (
          <button className={btnGhost + " flex items-center gap-1"} onClick={() => { keyring.lock(); setUnlocked(false); setSavedNote(null); }}>
            <Lock size={14} /> Kunci sekarang
          </button>
        ) : (
          <div className="flex gap-2">
            <input
              type="password"
              className={inputCls}
              placeholder={vault ? "Passphrase" : "Buat passphrase (min. 8 karakter)"}
              value={pass}
              onChange={(e) => setPass(e.target.value)}
            />
            <button
              className={btn + " flex items-center gap-1"}
              disabled={busy || pass.length < 8}
              onClick={() =>
                run(async () => {
                  if (vault) {
                    keyring.set(await unlockVault(vault, pass));
                  } else {
                    const { vault: v, masterKey } = await createVault(pass);
                    await getDb().vault.put({ key: "vault", ...v });
                    keyring.set(masterKey);
                  }
                  setPass("");
                  setUnlocked(true);
                }, "Kunci privasi terbuka untuk sesi ini")
              }
            >
              <LockOpen size={14} /> {vault ? "Buka" : "Buat"}
            </button>
          </div>
        )}
      </Card>

      <Card title="Sinkronisasi">
        <p className="text-sm text-stone-500">
          {outboxCount} perubahan menunggu di antrean lokal. Data tetap utuh di perangkat; sinkronisasi cloud aktif di fase backend.
        </p>
      </Card>
    </div>
  );
}
