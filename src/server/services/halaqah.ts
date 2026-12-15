import { randomBytes } from "node:crypto";
import type { Db } from "../db";
import { assertUuid, bad, conflict, forbidden, notFound } from "../errors";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // tanpa 0/O/1/I
export const MAX_MEMBERS = 7;
export const MIN_SHARING_FOR_STATS = 3;
const PRAYERS = ["fajr", "dhuhr", "asr", "maghrib", "isha"] as const;

export function inviteCode(len = 8): string {
  const b = randomBytes(len);
  return Array.from(b, (x) => CODE_ALPHABET[x % CODE_ALPHABET.length]).join("");
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function createCircle(db: Db, userId: string, nameRaw: unknown) {
  const name = String(nameRaw ?? "").trim();
  if (!name || name.length > 100) throw bad("Nama lingkaran 1–100 karakter");
  return db.asSystem(async (q) => {
    const owned = await q.query<{ n: string }>("SELECT count(*) n FROM halaqah_circles WHERE created_by = $1", [userId]);
    if (Number(owned.rows[0].n) >= 5) throw bad("Maksimal 5 lingkaran per akun");
    const code = inviteCode();
    const { rows } = await q.query<{ id: string }>(
      "INSERT INTO halaqah_circles (name, invite_code, created_by) VALUES ($1, $2, $3) RETURNING id",
      [name, code, userId],
    );
    await q.query("INSERT INTO halaqah_members (circle_id, user_id) VALUES ($1, $2)", [rows[0].id, userId]);
    return { id: rows[0].id, name, invite_code: code };
  });
}

/** Bergabung via kode undangan; kapasitas maks. 7 dijaga dengan row lock. */
export async function joinCircle(db: Db, userId: string, codeRaw: unknown) {
  const code = String(codeRaw ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{6,12}$/.test(code)) throw bad("Kode undangan tidak valid");
  return db.asSystem(async (q) => {
    const c = await q.query<{ id: string; name: string; max_members: number }>(
      "SELECT id, name, max_members FROM halaqah_circles WHERE invite_code = $1 FOR UPDATE",
      [code],
    );
    if (!c.rows[0]) throw notFound("Kode undangan tidak ditemukan");
    const circle = c.rows[0];
    const already = await q.query("SELECT 1 FROM halaqah_members WHERE circle_id = $1 AND user_id = $2", [circle.id, userId]);
    if (already.rows.length) return { id: circle.id, name: circle.name };
    const n = await q.query<{ n: string }>("SELECT count(*) n FROM halaqah_members WHERE circle_id = $1", [circle.id]);
    if (Number(n.rows[0].n) >= Math.min(MAX_MEMBERS, circle.max_members)) throw conflict("Lingkaran sudah penuh (maks. 7 anggota)");
    await q.query("INSERT INTO halaqah_members (circle_id, user_id) VALUES ($1, $2)", [circle.id, userId]);
    return { id: circle.id, name: circle.name };
  });
}

export async function leaveCircle(db: Db, userId: string, circleId: string) {
  assertUuid(circleId, "Lingkaran");
  await db.asUser(userId, (q) => q.query("DELETE FROM halaqah_members WHERE circle_id = $1", [circleId]));
}

export async function setSharing(db: Db, userId: string, circleId: string, share: boolean) {
  assertUuid(circleId, "Lingkaran");
  const { rows } = await db.asUser(userId, (q) =>
    q.query("UPDATE halaqah_members SET share_anonymous_stats = $2 WHERE circle_id = $1 RETURNING circle_id", [circleId, share]),
  );
  if (!rows.length) throw notFound();
  if (!share) await db.asUser(userId, (q) => q.query("DELETE FROM halaqah_signals WHERE circle_id = $1", [circleId]));
}

export async function myCircles(db: Db, userId: string) {
  const { rows } = await db.asUser(userId, (q) =>
    q.query<{ id: string; name: string; invite_code: string; share_anonymous_stats: boolean; is_owner: boolean }>(
      `SELECT c.id, c.name, c.invite_code, m.share_anonymous_stats, (c.created_by = current_app_user()) AS is_owner
       FROM halaqah_circles c JOIN halaqah_members m ON m.circle_id = c.id ORDER BY c.created_at`,
    ),
  );
  return rows;
}

/**
 * Sinyal shalat hari ini dikirim ke SEMUA lingkaran tempat pengguna berbagi.
 * Hanya mencatat "sudah", tidak ada status detail (jamaah/munfarid/qadha).
 */
export async function recordSignals(db: Db, userId: string, dateRaw: unknown, prayersRaw: unknown) {
  const date = String(dateRaw ?? "");
  if (!DATE_RE.test(date)) throw bad("Tanggal tidak valid");
  const prayers = Array.isArray(prayersRaw) ? prayersRaw.map(String).filter((p) => (PRAYERS as readonly string[]).includes(p)) : [];
  await db.asUser(userId, async (q) => {
    const circles = await q.query<{ circle_id: string }>("SELECT circle_id FROM halaqah_members WHERE share_anonymous_stats");
    for (const { circle_id } of circles.rows) {
      for (const p of prayers) {
        await q.query(
          "INSERT INTO halaqah_signals (circle_id, user_id, signal_date, prayer) VALUES ($1, current_app_user(), $2, $3) ON CONFLICT DO NOTHING",
          [circle_id, date, p],
        );
      }
    }
  });
  return { ok: true };
}

export interface CircleSummary {
  member_count: number;
  sharing_count: number;
  hidden: boolean;
  prayers: Record<(typeof PRAYERS)[number], number> | null;
}

export async function summary(db: Db, userId: string, circleId: string, dateRaw: unknown): Promise<CircleSummary> {
  assertUuid(circleId, "Lingkaran");
  const date = String(dateRaw ?? "");
  if (!DATE_RE.test(date)) throw bad("Tanggal tidak valid");
  try {
    const { rows } = await db.asUser(userId, (q) =>
      q.query<{ member_count: number; sharing_count: number; fajr: number | null; dhuhr: number | null; asr: number | null; maghrib: number | null; isha: number | null; hidden: boolean }>(
        "SELECT * FROM halaqah_summary($1, $2)",
        [circleId, date],
      ),
    );
    const r = rows[0];
    return {
      member_count: Number(r.member_count),
      sharing_count: Number(r.sharing_count),
      hidden: r.hidden,
      prayers: r.hidden ? null : { fajr: Number(r.fajr), dhuhr: Number(r.dhuhr), asr: Number(r.asr), maghrib: Number(r.maghrib), isha: Number(r.isha) },
    };
  } catch (e) {
    if (String((e as Error).message).includes("bukan anggota")) throw forbidden("Anda bukan anggota lingkaran ini");
    throw e;
  }
}

/* ---------------- Doa Wall ---------------- */

export async function listDoa(db: Db, userId: string, circleId: string) {
  assertUuid(circleId, "Lingkaran");
  const { rows } = await db.asUser(userId, (q) =>
    q.query<{ id: string; content: string; aamiin_count: number; created_at: string; expires_at: string; is_mine: boolean; author_name: string | null; i_aamiin: boolean }>(
      `SELECT p.id, p.content, p.aamiin_count, p.created_at, p.expires_at,
              (p.author_id = current_app_user()) AS is_mine,
              CASE WHEN p.is_anonymous THEN NULL ELSE (SELECT full_name FROM users_public WHERE id = p.author_id) END AS author_name,
              EXISTS (SELECT 1 FROM doa_aamiin a WHERE a.post_id = p.id AND a.user_id = current_app_user()) AS i_aamiin
       FROM doa_wall_posts p WHERE p.circle_id = $1 ORDER BY p.created_at DESC LIMIT 100`,
      [circleId],
    ),
  );
  return rows;
}

export async function postDoa(db: Db, userId: string, circleId: string, contentRaw: unknown, anonymous = true) {
  assertUuid(circleId, "Lingkaran");
  const content = String(contentRaw ?? "").trim();
  if (!content || content.length > 500) throw bad("Doa 1–500 karakter");
  try {
    const { rows } = await db.asUser(userId, (q) =>
      q.query<{ id: string }>(
        "INSERT INTO doa_wall_posts (circle_id, author_id, is_anonymous, content) VALUES ($1, current_app_user(), $2, $3) RETURNING id",
        [circleId, anonymous, content],
      ),
    );
    return rows[0];
  } catch (e) {
    if (String((e as Error).message).includes("row-level security")) throw forbidden("Anda bukan anggota lingkaran ini");
    throw e;
  }
}

export async function aamiin(db: Db, userId: string, postId: string) {
  assertUuid(postId, "Doa");
  return db.asUser(userId, async (q) => {
    const visible = await q.query("SELECT 1 FROM doa_wall_posts WHERE id = $1", [postId]);
    if (!visible.rows.length) throw notFound("Doa tidak ditemukan");
    await q.query("INSERT INTO doa_aamiin (post_id, user_id) VALUES ($1, current_app_user()) ON CONFLICT DO NOTHING", [postId]);
    const { rows } = await q.query<{ doa_aamiin_refresh: number }>("SELECT doa_aamiin_refresh($1)", [postId]);
    return { aamiin_count: Number(rows[0].doa_aamiin_refresh) };
  });
}
