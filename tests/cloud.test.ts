import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { makeDb, type Db } from "@/server/db";
import { migrationSql } from "@/server/migrate";
import * as auth from "@/server/services/auth";
import * as sync from "@/server/services/sync";
import * as hq from "@/server/services/halaqah";

let db: Db;
let pg: PGlite;

beforeAll(async () => {
  pg = new PGlite();
  // pemilik skema non-superuser agar RLS diuji realistis (superuser selalu bypass)
  await pg.exec(migrationSql());
  await pg.exec(migrationSql()); // idempoten
  let chain = Promise.resolve();
  db = makeDb(async () => {
    // PGlite satu koneksi: serialisasi transaksi
    let release!: () => void;
    const prev = chain;
    chain = new Promise<void>((r) => (release = r));
    await prev;
    return { exec: (sql, params) => (params ? pg.query(sql, params) : pg.exec(sql).then((r) => r.at(-1) ?? { rows: [] })), release };
  });
}, 60_000);

const env = (over: Partial<sync.EnvelopeChange> = {}): sync.EnvelopeChange => ({
  idempotency_key: `k-${Math.random()}`,
  table: "ibadah_logs",
  record_id: "rec-1",
  op: "UPSERT",
  sync_version: 1,
  ciphertext: "Y2lwaGVy",
  iv: "aXY=",
  ...over,
});

async function newUser(email: string) {
  return (await auth.signup(db, { email, password: "kata-sandi-panjang", full_name: email.split("@")[0] })).user;
}

describe("auth", () => {
  it("daftar, masuk, sesi, keluar", async () => {
    const s = await auth.signup(db, { email: "Aisyah@Example.com", password: "kata-sandi-panjang" });
    expect(s.user.email).toBe("aisyah@example.com");
    await expect(auth.signup(db, { email: "aisyah@example.com", password: "kata-sandi-panjang" })).rejects.toThrow("sudah terdaftar");
    await expect(auth.signup(db, { email: "x@y.z", password: "pendek" })).rejects.toThrow("minimal 10");
    await expect(auth.login(db, { email: "aisyah@example.com", password: "salah-salah-salah" })).rejects.toThrow("salah");
    const l = await auth.login(db, { email: "aisyah@example.com", password: "kata-sandi-panjang" });
    expect(await auth.resolveSession(db, l.token)).toBe(s.user.id);
    await auth.logout(db, l.token);
    expect(await auth.resolveSession(db, l.token)).toBeNull();
    expect(await auth.resolveSession(db, "token-palsu")).toBeNull();
  });

  it("token sesi disimpan sebagai hash, bukan token mentah", async () => {
    const s = await auth.signup(db, { email: "hash@example.com", password: "kata-sandi-panjang" });
    const { rows } = await pg.query<{ token_hash: string }>("SELECT token_hash FROM sessions WHERE user_id = $1", [s.user.id]);
    expect(rows[0].token_hash).not.toBe(s.token);
    expect(rows[0].token_hash).toBe(auth.hashToken(s.token));
  });

  it("vault: validasi, tidak menimpa tanpa izin", async () => {
    const u = await newUser("vault@example.com");
    const vault = { kdf: "PBKDF2-SHA256", iterations: 600000, salt: "s", encrypted_master_key: "w", check_ct: "c", check_iv: "i", extra: "dibuang" };
    await expect(auth.putVault(db, u.id, { ...vault, iterations: 10 })).rejects.toThrow("Iterasi");
    await auth.putVault(db, u.id, vault);
    expect(await auth.getVault(db, u.id)).not.toHaveProperty("extra");
    await expect(auth.putVault(db, u.id, vault)).rejects.toThrow("sudah ada");
    expect((await auth.me(db, u.id)).has_vault).toBe(true);
  });
});

describe("sinkronisasi zero-knowledge", () => {
  it("push idempoten, konflik versi, pull berurutan", async () => {
    const u = await newUser("sync@example.com");
    const c1 = env({ sync_version: 1 });
    expect((await sync.push(db, u.id, [c1])).acked).toEqual([c1.idempotency_key]);
    // retry dengan kunci sama: di-ack tanpa menulis ulang
    const again = await sync.push(db, u.id, [c1]);
    expect(again.acked).toEqual([c1.idempotency_key]);
    expect(again.conflicts).toHaveLength(0);

    await sync.push(db, u.id, [env({ sync_version: 3, ciphertext: "djM=" })]);
    const stale = await sync.push(db, u.id, [env({ sync_version: 2, ciphertext: "basi" })]);
    expect(stale.conflicts[0].server_version).toBe(3);
    expect(stale.acked).toHaveLength(1);

    await sync.push(db, u.id, [env({ record_id: "rec-2", table: "tadabbur_journals" })]);
    const p = await sync.pull(db, u.id, 0);
    expect(p.changes.map((c) => c.record_id)).toEqual(["rec-1", "rec-2"]);
    expect(p.changes[0]).toMatchObject({ version: 3, ciphertext: "djM=" });
    const p2 = await sync.pull(db, u.id, p.cursor);
    expect(p2.changes).toHaveLength(0);
  });

  it("RLS: pengguna lain tidak bisa membaca amplop", async () => {
    const a = await newUser("a@example.com");
    const b = await newUser("b@example.com");
    await sync.push(db, a.id, [env({ record_id: "rahasia-a" })]);
    expect((await sync.pull(db, b.id, 0)).changes).toHaveLength(0);
    // query mentah sebagai b juga tidak melihat apa pun
    const raw = await db.asUser(b.id, (q) => q.query("SELECT * FROM sync_records WHERE record_id = 'rahasia-a'"));
    expect(raw.rows).toHaveLength(0);
    // app_user tidak punya hak sama sekali atas tabel sesi
    await expect(db.asUser(b.id, (q) => q.query("SELECT * FROM sessions"))).rejects.toThrow("permission denied");
    const users = await db.asUser(b.id, (q) => q.query<{ id: string }>("SELECT id FROM users"));
    expect(users.rows.map((r) => r.id)).toEqual([b.id]);
  });

  it("validasi: tabel tak dikenal & batch terlalu besar ditolak", () => {
    expect(() => sync.validateChanges({ changes: [env({ table: "users" })] })).toThrow("Tabel");
    expect(() => sync.validateChanges({ changes: Array.from({ length: 51 }, () => env()) })).toThrow();
    expect(() => sync.validateChanges({ changes: [env({ sync_version: 0 })] })).toThrow();
  });
});

describe("Halaqah anti-riya'", () => {
  it("maks. 7 anggota, rasio anonim, identitas tersembunyi", async () => {
    const owner = await newUser("imam@example.com");
    const circle = await hq.createCircle(db, owner.id, "Lingkaran Subuh");
    const others = [];
    for (let i = 1; i <= 6; i++) {
      const u = await newUser(`m${i}@example.com`);
      await hq.joinCircle(db, u.id, circle.invite_code);
      others.push(u);
    }
    const eighth = await newUser("m8@example.com");
    await expect(hq.joinCircle(db, eighth.id, circle.invite_code)).rejects.toThrow("penuh");
    await expect(hq.summary(db, eighth.id, circle.id, "2026-12-15")).rejects.toThrow("bukan anggota");

    // 4 dari 7 sudah Subuh
    for (const u of [owner, ...others.slice(0, 3)]) await hq.recordSignals(db, u.id, "2026-12-15", ["fajr"]);
    const s = await hq.summary(db, others[5].id, circle.id, "2026-12-15");
    expect(s).toMatchObject({ member_count: 7, sharing_count: 7, hidden: false });
    expect(s.prayers?.fajr).toBe(4);

    // anggota tidak bisa melihat siapa saja anggota lain atau sinyal mereka
    const members = await db.asUser(others[5].id, (q) => q.query("SELECT * FROM halaqah_members"));
    expect(members.rows).toHaveLength(1);
    const signals = await db.asUser(others[5].id, (q) => q.query("SELECT * FROM halaqah_signals"));
    expect(signals.rows).toHaveLength(0);
  });

  it("statistik disembunyikan bila anggota yang berbagi < 3", async () => {
    const a = await newUser("duo-a@example.com");
    const b = await newUser("duo-b@example.com");
    const c = await hq.createCircle(db, a.id, "Berdua");
    await hq.joinCircle(db, b.id, c.invite_code);
    await hq.recordSignals(db, a.id, "2026-12-15", ["fajr"]);
    const s = await hq.summary(db, b.id, c.id, "2026-12-15");
    expect(s.hidden).toBe(true);
    expect(s.prayers).toBeNull();
  });

  it("berhenti berbagi menghapus sinyal dan mengecualikan dari agregat", async () => {
    const users = [];
    for (let i = 0; i < 4; i++) users.push(await newUser(`share${i}@example.com`));
    const c = await hq.createCircle(db, users[0].id, "Berbagi");
    for (const u of users.slice(1)) await hq.joinCircle(db, u.id, c.invite_code);
    for (const u of users) await hq.recordSignals(db, u.id, "2026-12-15", ["isha"]);
    await hq.setSharing(db, users[1].id, c.id, false);
    const s = await hq.summary(db, users[0].id, c.id, "2026-12-15");
    expect(s.sharing_count).toBe(3);
    expect(s.prayers?.isha).toBe(3);
  });

  it("Doa Wall: anonim, aamiin sekali per orang, non-anggota ditolak", async () => {
    const a = await newUser("doa-a@example.com");
    const b = await newUser("doa-b@example.com");
    const x = await newUser("doa-x@example.com");
    const c = await hq.createCircle(db, a.id, "Doa");
    await hq.joinCircle(db, b.id, c.invite_code);
    const p = await hq.postDoa(db, a.id, c.id, "Mohon doa untuk kesembuhan ibu saya");
    await hq.postDoa(db, a.id, c.id, "Doa bernama", false);
    await expect(hq.postDoa(db, x.id, c.id, "menyusup")).rejects.toThrow("bukan anggota");
    await expect(hq.postDoa(db, a.id, c.id, "x".repeat(501))).rejects.toThrow();

    const list = await hq.listDoa(db, b.id, c.id);
    const anon = list.find((d) => d.id === p.id)!;
    expect(anon.author_name).toBeNull();
    expect(anon.is_mine).toBe(false);
    expect(JSON.stringify(anon)).not.toContain(a.id);
    expect(list.find((d) => d.content === "Doa bernama")?.author_name).toBe("doa-a");

    expect((await hq.aamiin(db, b.id, p.id)).aamiin_count).toBe(1);
    expect((await hq.aamiin(db, b.id, p.id)).aamiin_count).toBe(1);
    expect((await hq.aamiin(db, a.id, p.id)).aamiin_count).toBe(2);
    await expect(hq.aamiin(db, x.id, p.id)).rejects.toThrow("tidak ditemukan");
    expect(await hq.listDoa(db, x.id, c.id)).toHaveLength(0);
  });
});

describe("validasi id", () => {
  it("id bukan UUID → tidak ditemukan, bukan error server", async () => {
    const u = await newUser("uuid@example.com");
    await expect(hq.summary(db, u.id, "bukan-uuid", "2026-12-15")).rejects.toThrow("tidak ditemukan");
    await expect(hq.aamiin(db, u.id, "../../etc")).rejects.toThrow("tidak ditemukan");
  });
});
