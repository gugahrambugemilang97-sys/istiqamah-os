import { createHash, randomBytes, scrypt as _scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Db } from "../db";
import { bad, conflict, unauthorized } from "../errors";

const scrypt = promisify(_scrypt) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const SESSION_DAYS = 30;

/** Hash kata sandi login (scrypt). Ini BUKAN passphrase vault: keduanya terpisah. */
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, N, r, p, salt, key] = stored.split("$");
  if (alg !== "scrypt") return false;
  const expected = Buffer.from(key, "base64");
  const got = await scrypt(pw, Buffer.from(salt, "base64"), expected.length, { N: +N, r: +r, p: +p, maxmem: SCRYPT.maxmem });
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Hash palsu agar waktu respons login sama untuk email yang tidak terdaftar
const DUMMY_HASH = hashPassword("dummy-password-for-timing");

export interface PublicUser {
  id: string;
  email: string;
  full_name: string;
  has_vault: boolean;
}

async function createSession(db: Db, userId: string): Promise<{ token: string; expires: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.asSystem((q) =>
    q.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", [hashToken(token), userId, expires.toISOString()]),
  );
  return { token, expires };
}

export async function signup(db: Db, input: { email?: unknown; password?: unknown; full_name?: unknown }) {
  const email = String(input.email ?? "").trim().toLowerCase();
  const password = String(input.password ?? "");
  const full_name = String(input.full_name ?? "").trim() || email.split("@")[0];
  if (!EMAIL_RE.test(email) || email.length > 255) throw bad("Email tidak valid");
  if (password.length < 10) throw bad("Kata sandi minimal 10 karakter");
  if (full_name.length > 120) throw bad("Nama terlalu panjang");
  const hash = await hashPassword(password);
  const user = await db.asSystem(async (q) => {
    const exists = await q.query("SELECT 1 FROM users WHERE email = $1", [email]);
    if (exists.rows.length) throw conflict("Email sudah terdaftar");
    const { rows } = await q.query<{ id: string }>(
      "INSERT INTO users (email, password_hash, full_name) VALUES ($1, $2, $3) RETURNING id",
      [email, hash, full_name],
    );
    await q.query("INSERT INTO subscriptions (user_id, tier, status) VALUES ($1, 'FREE', 'ACTIVE')", [rows[0].id]);
    return rows[0];
  });
  return { user: { id: user.id, email, full_name, has_vault: false } as PublicUser, ...(await createSession(db, user.id)) };
}

export async function login(db: Db, input: { email?: unknown; password?: unknown }) {
  const email = String(input.email ?? "").trim().toLowerCase();
  const password = String(input.password ?? "");
  const { rows } = await db.asSystem((q) =>
    q.query<{ id: string; password_hash: string; full_name: string; encrypted_master_key: string | null }>(
      "SELECT id, password_hash, full_name, encrypted_master_key FROM users WHERE email = $1",
      [email],
    ),
  );
  const u = rows[0];
  const ok = await verifyPassword(password, u?.password_hash ?? (await DUMMY_HASH));
  if (!u || !ok) throw unauthorized("Email atau kata sandi salah");
  return {
    user: { id: u.id, email, full_name: u.full_name, has_vault: !!u.encrypted_master_key } as PublicUser,
    ...(await createSession(db, u.id)),
  };
}

/** Mengembalikan user id untuk token sesi yang valid, atau null. */
export async function resolveSession(db: Db, token: string | undefined | null): Promise<string | null> {
  if (!token) return null;
  const { rows } = await db.asSystem((q) =>
    q.query<{ user_id: string }>("SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > NOW()", [hashToken(token)]),
  );
  return rows[0]?.user_id ?? null;
}

export async function logout(db: Db, token: string | undefined | null) {
  if (!token) return;
  await db.asSystem((q) => q.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]));
}

export async function me(db: Db, userId: string): Promise<PublicUser> {
  const { rows } = await db.asUser(userId, (q) =>
    q.query<{ id: string; email: string; full_name: string; encrypted_master_key: string | null }>(
      "SELECT id, email, full_name, encrypted_master_key FROM users",
    ),
  );
  if (!rows[0]) throw unauthorized();
  return { id: rows[0].id, email: rows[0].email, full_name: rows[0].full_name, has_vault: !!rows[0].encrypted_master_key };
}

/* ---------- Vault: master key terbungkus passphrase (zero-knowledge) ---------- */

const VAULT_KEYS = ["kdf", "iterations", "salt", "encrypted_master_key", "check_ct", "check_iv"] as const;

export function validateVault(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object") throw bad("Vault tidak valid");
  const o = v as Record<string, unknown>;
  for (const k of VAULT_KEYS) if (o[k] == null) throw bad(`Vault tidak lengkap: ${k}`);
  if (o.kdf !== "PBKDF2-SHA256") throw bad("KDF tidak didukung");
  if (typeof o.iterations !== "number" || o.iterations < 100_000) throw bad("Iterasi KDF terlalu rendah");
  const clean = Object.fromEntries(VAULT_KEYS.map((k) => [k, o[k]]));
  if (JSON.stringify(clean).length > 4096) throw bad("Vault terlalu besar");
  return clean;
}

export async function putVault(db: Db, userId: string, vault: unknown, opts: { replace?: boolean } = {}) {
  const clean = validateVault(vault);
  await db.asUser(userId, async (q) => {
    const { rows } = await q.query<{ encrypted_master_key: string | null }>("SELECT encrypted_master_key FROM users");
    // Mencegah perangkat lain menimpa vault secara tidak sengaja (data lama jadi tak terbaca)
    if (rows[0]?.encrypted_master_key && !opts.replace) throw conflict("Vault sudah ada di akun ini");
    await q.query("UPDATE users SET encrypted_master_key = $1, updated_at = NOW()", [JSON.stringify(clean)]);
  });
}

export async function getVault(db: Db, userId: string): Promise<Record<string, unknown> | null> {
  const { rows } = await db.asUser(userId, (q) => q.query<{ encrypted_master_key: string | null }>("SELECT encrypted_master_key FROM users"));
  return rows[0]?.encrypted_master_key ? JSON.parse(rows[0].encrypted_master_key) : null;
}
