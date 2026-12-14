/**
 * Enkripsi Zero-Knowledge sisi klien (Web Crypto API).
 *
 * Skema envelope:
 *   passphrase --PBKDF2-SHA256 (600.000 iterasi, salt 16 byte)--> KEK (AES-KW 256)
 *   Master Key (AES-GCM 256, acak) dibungkus oleh KEK -> `encrypted_master_key`
 *   Data sensitif dienkripsi dengan Master Key (AES-256-GCM, IV 12 byte acak)
 *
 * Server hanya pernah melihat: salt, master key terbungkus, ciphertext, dan IV.
 * Argon2id belum tersedia native di Web Crypto; rencana Fase berikutnya memakai
 * WASM (mis. hash-wasm) dengan `kdf` versi 2 tanpa memecah data lama.
 */

const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const PBKDF2_ITERATIONS = 600_000;

export function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(n)));
}

export interface WrappedVault {
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string; // base64
  encrypted_master_key: string; // base64 (AES-KW)
  /** Ciphertext uji untuk memverifikasi passphrase tanpa menyimpan hash-nya */
  check_ct: string;
  check_iv: string;
}

async function deriveKek(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const base = await subtle().importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    base,
    { name: "AES-KW", length: 256 },
    false,
    ["wrapKey", "unwrapKey"],
  );
}

const CHECK_PLAINTEXT = "istiqamah-os:vault-check:v1";

/** Membuat vault baru: master key acak dibungkus dengan passphrase pengguna. */
export async function createVault(
  passphrase: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<{ vault: WrappedVault; masterKey: CryptoKey }> {
  if (passphrase.length < 8) throw new Error("Passphrase minimal 8 karakter");
  const salt = randomBytes(16);
  const kek = await deriveKek(passphrase, salt, iterations);
  const masterKey = await subtle().generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);
  const wrapped = await subtle().wrapKey("raw", masterKey, kek, "AES-KW");
  const check = await encryptString(masterKey, CHECK_PLAINTEXT);
  return {
    vault: {
      kdf: "PBKDF2-SHA256",
      iterations,
      salt: toB64(salt),
      encrypted_master_key: toB64(wrapped),
      check_ct: check.ciphertext,
      check_iv: check.iv,
    },
    masterKey,
  };
}

/** Membuka vault. Melempar error bila passphrase salah. */
export async function unlockVault(vault: WrappedVault, passphrase: string): Promise<CryptoKey> {
  const kek = await deriveKek(passphrase, fromB64(vault.salt), vault.iterations);
  let masterKey: CryptoKey;
  try {
    masterKey = await subtle().unwrapKey(
      "raw",
      fromB64(vault.encrypted_master_key),
      kek,
      "AES-KW",
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } catch {
    throw new Error("Passphrase salah");
  }
  const check = await decryptString(masterKey, { ciphertext: vault.check_ct, iv: vault.check_iv });
  if (check !== CHECK_PLAINTEXT) throw new Error("Passphrase salah");
  return masterKey;
}

export interface Sealed {
  ciphertext: string; // base64
  iv: string; // base64, 12 byte
}

export async function encryptString(key: CryptoKey, plaintext: string, aad?: string): Promise<Sealed> {
  const iv = randomBytes(12);
  const ct = await subtle().encrypt(
    { name: "AES-GCM", iv, ...(aad ? { additionalData: enc.encode(aad) } : {}) },
    key,
    enc.encode(plaintext),
  );
  return { ciphertext: toB64(ct), iv: toB64(iv) };
}

export async function decryptString(key: CryptoKey, sealed: Sealed, aad?: string): Promise<string> {
  const pt = await subtle().decrypt(
    { name: "AES-GCM", iv: fromB64(sealed.iv), ...(aad ? { additionalData: enc.encode(aad) } : {}) },
    key,
    fromB64(sealed.ciphertext),
  );
  return dec.decode(pt);
}

/* Penyimpanan kunci di memori saja (tidak pernah ke disk) untuk sesi aktif. */
let sessionKey: CryptoKey | null = null;
export const keyring = {
  set(k: CryptoKey | null) {
    sessionKey = k;
  },
  get(): CryptoKey | null {
    return sessionKey;
  },
  lock() {
    sessionKey = null;
  },
};
