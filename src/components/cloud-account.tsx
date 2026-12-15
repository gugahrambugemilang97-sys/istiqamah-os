"use client";
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Cloud, CloudOff, RefreshCw } from "lucide-react";
import { getDb } from "@/lib/db/schema";
import { keyring } from "@/lib/crypto/e2ee";
import {
  ApiError,
  api,
  cacheAccount,
  cachedAccount,
  reconcileVault,
  syncNow,
  type CloudUser,
  type VaultReconcile,
} from "@/lib/sync/cloud";
import { UnlockForm } from "./vault-gate";

const inputCls = "w-full rounded-xl border border-stone-200 bg-transparent px-3 py-2 text-sm dark:border-night-700";

const VAULT_MSG: Record<VaultReconcile["status"], string> = {
  OK: "Kunci privasi akun dan perangkat ini sama.",
  DOWNLOADED: "Kunci privasi akun diunduh. Masukkan passphrase Anda untuk membuka data.",
  UPLOADED: "Kunci privasi (terbungkus passphrase) disimpan ke akun. Server tetap tidak bisa membacanya.",
  NEED_PASSPHRASE: "Buat passphrase privasi dulu. Data hanya bisa disinkronkan setelah terenkripsi.",
  MISMATCH: "Perangkat ini memakai kunci privasi yang berbeda dari akun. Sinkronisasi dijeda agar data tidak tercampur.",
};

export function CloudAccount() {
  const [cloud, setCloud] = useState<boolean | null>(null);
  const [user, setUser] = useState<CloudUser | null>(null);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [vaultState, setVaultState] = useState<VaultReconcile["status"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const pending = useLiveQuery(() => getDb().outbox.count(), []) ?? 0;
  const lastSync = useLiveQuery(() => getDb().sync_state.get("cursor"), []);

  useEffect(() => {
    setUnlocked(!!keyring.get());
    setUser(cachedAccount());
    api<{ cloud: boolean }>("/api/health")
      .then((r) => setCloud(r.cloud))
      .catch(() => setCloud(false));
    api<{ user: CloudUser }>("/api/auth/me")
      .then((r) => {
        setUser(r.user);
        cacheAccount(r.user);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) {
          setUser(null);
          cacheAccount(null);
        }
      });
  }, []);

  const afterAuth = async (u: CloudUser) => {
    cacheAccount(u);
    setUser(u);
    const v = await reconcileVault();
    setVaultState(v.status);
    if (v.status === "MISMATCH") cacheAccount(null);
    if ((v.status === "OK" || v.status === "UPLOADED") && keyring.get()) await doSync();
  };

  const doSync = async () => {
    setBusy(true);
    try {
      const r = await syncNow();
      setMsg(`Tersinkron: ${r.pushed} terkirim, ${r.pulled} diterima${r.conflicts ? `, ${r.conflicts} konflik diselesaikan (versi server dipakai)` : ""}.`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (cloud === false) {
    return (
      <p className="flex items-center gap-2 text-sm text-stone-500">
        <CloudOff size={16} /> Server sinkronisasi belum aktif. Data tetap aman di perangkat ini ({pending} perubahan menunggu).
      </p>
    );
  }

  if (!user) {
    return (
      <form
        className="space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const r = await api<{ user: CloudUser }>(`/api/auth/${mode}`, { body: { email, password, full_name: name } });
            setPassword("");
            await afterAuth(r.user);
          } catch (e) {
            setMsg(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="text-xs text-stone-500">
          Akun dipakai untuk sinkronisasi antar-perangkat dan Halaqah. Kata sandi akun berbeda dari passphrase privasi; server tidak pernah
          menerima passphrase, jadi isi data Anda tetap tidak bisa dibaca server.
        </p>
        {mode === "signup" && <input className={inputCls} placeholder="Nama tampilan" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />}
        <input className={inputCls} type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input
          className={inputCls}
          type="password"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          placeholder={mode === "signup" ? "Kata sandi akun (min. 10 karakter)" : "Kata sandi akun"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <div className="flex items-center gap-3">
          <button disabled={busy} className="rounded-xl bg-sage-600 px-4 py-2 text-sm text-white disabled:opacity-40">
            {mode === "signup" ? "Daftar" : "Masuk"}
          </button>
          <button type="button" className="text-sm text-sage-700 underline dark:text-sage-100" onClick={() => setMode(mode === "login" ? "signup" : "login")}>
            {mode === "login" ? "Belum punya akun? Daftar" : "Sudah punya akun? Masuk"}
          </button>
        </div>
        {msg && <p className="text-sm text-red-600">{msg}</p>}
      </form>
    );
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center gap-2">
        <Cloud size={16} className="text-sage-600" /> Masuk sebagai <span className="font-medium">{user.email}</span>
      </div>
      {vaultState && <p className="rounded-xl bg-stone-50 p-2 text-xs dark:bg-night-700">{VAULT_MSG[vaultState]}</p>}
      {(!unlocked || vaultState === "NEED_PASSPHRASE") && vaultState !== "MISMATCH" && (
        <UnlockForm
          compact
          onUnlocked={async () => {
            setUnlocked(true);
            await afterAuth(user);
          }}
        />
      )}
      <p className="text-xs text-stone-500">
        {pending} perubahan menunggu · terakhir sinkron{" "}
        {lastSync?.last_synced_at ? new Date(lastSync.last_synced_at).toLocaleString("id-ID") : "belum pernah"}
      </p>
      <div className="flex gap-2">
        <button
          disabled={busy || !unlocked || vaultState === "MISMATCH"}
          onClick={() => void doSync()}
          className="flex items-center gap-1 rounded-xl bg-sage-600 px-3 py-2 text-white disabled:opacity-40"
        >
          <RefreshCw size={14} className={busy ? "animate-spin" : ""} /> Sinkronkan sekarang
        </button>
        <button
          className="rounded-xl border border-stone-200 px-3 py-2 dark:border-night-700"
          onClick={async () => {
            await api("/api/auth/logout", { body: {} }).catch(() => {});
            cacheAccount(null);
            setUser(null);
            setVaultState(null);
          }}
        >
          Keluar
        </button>
      </div>
      {msg && <p className="text-xs text-stone-500">{msg}</p>}
    </div>
  );
}
