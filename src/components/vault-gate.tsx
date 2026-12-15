"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Lock, LockOpen } from "lucide-react";
import { getDb } from "@/lib/db/schema";
import { createVault, keyring, unlockVault } from "@/lib/crypto/e2ee";

/** Hook status kunci privasi (kunci hanya di memori, hilang saat tab ditutup). */
export function useVault() {
  const vault = useLiveQuery(() => getDb().vault.get("vault"), []);
  const [unlocked, setUnlocked] = useState(false);
  useEffect(() => setUnlocked(!!keyring.get()), []);
  return {
    hasVault: !!vault,
    unlocked,
    async unlock(pass: string) {
      if (vault) keyring.set(await unlockVault(vault, pass));
      else {
        const { vault: v, masterKey } = await createVault(pass);
        await getDb().vault.put({ key: "vault", ...v });
        keyring.set(masterKey);
      }
      setUnlocked(true);
    },
    lock() {
      keyring.lock();
      setUnlocked(false);
    },
  };
}

export function UnlockForm({ onUnlocked, compact }: { onUnlocked?: () => void; compact?: boolean }) {
  const v = useVault();
  const [pass, setPass] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (v.unlocked) {
    return (
      <button
        className="flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-2 text-sm dark:border-night-700"
        onClick={() => v.lock()}
      >
        <Lock size={14} /> Kunci sekarang
      </button>
    );
  }
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await v.unlock(pass);
          setPass("");
          setErr(null);
          onUnlocked?.();
        } catch (e) {
          setErr(e instanceof Error ? e.message : String(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      {!compact && (
        <p className="text-xs text-stone-500">
          Data sensitif dienkripsi AES-256-GCM di perangkat dengan kunci dari passphrase Anda (PBKDF2-SHA256, 600.000 iterasi).
          Passphrase tidak pernah disimpan atau dikirim. Jika lupa, data terenkripsi tidak dapat dipulihkan.
        </p>
      )}
      <div className="flex gap-2">
        <input
          type="password"
          autoComplete={v.hasVault ? "current-password" : "new-password"}
          className="w-full rounded-xl border border-stone-200 bg-transparent px-3 py-2 text-sm dark:border-night-700"
          placeholder={v.hasVault ? "Passphrase" : "Buat passphrase (min. 8 karakter)"}
          value={pass}
          onChange={(e) => setPass(e.target.value)}
        />
        <button
          disabled={busy || pass.length < 8}
          className="flex shrink-0 items-center gap-1 rounded-xl bg-sage-600 px-3 py-2 text-sm text-white disabled:opacity-40"
        >
          <LockOpen size={14} /> {busy ? "…" : v.hasVault ? "Buka" : "Buat"}
        </button>
      </div>
      {err && <p className="text-sm text-red-600">{err}</p>}
    </form>
  );
}

/** Menampilkan anak hanya bila kunci privasi terbuka. */
export function VaultGate({ children, what }: { children: ReactNode; what: string }) {
  const v = useVault();
  const [, force] = useState(0);
  if (v.unlocked || keyring.get()) return <>{children}</>;
  return (
    <div className="space-y-3 rounded-3xl bg-white p-4 dark:bg-night-800">
      <div className="flex items-center gap-2 font-semibold">
        <Lock size={16} /> {what} terenkripsi
      </div>
      <UnlockForm onUnlocked={() => force((n) => n + 1)} />
    </div>
  );
}
