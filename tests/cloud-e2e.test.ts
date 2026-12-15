/**
 * Dua "perangkat" (dua database IndexedDB) disinkronkan lewat layanan server
 * sungguhan di atas PostgreSQL in-process (PGlite). fetch dialihkan ke service.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { makeDb, type Db } from "@/server/db";
import { migrationSql } from "@/server/migrate";
import * as auth from "@/server/services/auth";
import * as sync from "@/server/services/sync";
import { IstiqamahDB, getDb, setDb } from "@/lib/db/schema";
import { createVault, keyring, unlockVault } from "@/lib/crypto/e2ee";
import { reconcileVault, syncNow } from "@/lib/sync/cloud";
import { saveSettings, upsertIbadahLog, getSettings } from "@/lib/db/repo";
import { saveJournal, readJournal } from "@/lib/db/repo-fase2";
import { DEFAULT_HABITS, ensureSeedHabits } from "@/lib/habits/seed";

let db: Db;
let pg: PGlite;
let userId: string;
const wire: string[] = []; // semua body yang "dikirim lewat jaringan"

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(migrationSql());
  let chain = Promise.resolve();
  db = makeDb(async () => {
    let release!: () => void;
    const prev = chain;
    chain = new Promise<void>((r) => (release = r));
    await prev;
    return { exec: (sql, params) => (params ? pg.query(sql, params) : pg.exec(sql).then((r) => r.at(-1) ?? { rows: [] })), release };
  });
  userId = (await auth.signup(db, { email: "dua@perangkat.id", password: "kata-sandi-panjang" })).user.id;

  vi.stubGlobal("fetch", async (url: string, init?: { method?: string; body?: string }) => {
    const u = new URL(url, "http://local");
    const body = init?.body ? JSON.parse(init.body) : undefined;
    if (init?.body) wire.push(init.body);
    let out: unknown;
    if (u.pathname === "/api/sync/push") out = await sync.push(db, userId, sync.validateChanges(body));
    else if (u.pathname === "/api/sync/pull") out = await sync.pull(db, userId, Number(u.searchParams.get("since")));
    else if (u.pathname === "/api/vault" && init?.method === "PUT") out = (await auth.putVault(db, userId, body.vault), { ok: true });
    else if (u.pathname === "/api/vault") out = { vault: await auth.getVault(db, userId) };
    else throw new Error(`rute tidak dimock: ${u.pathname}`);
    return new Response(JSON.stringify(out), { status: 200, headers: { "content-type": "application/json" } });
  });
}, 60_000);

const PASS = "passphrase-rahasia";

describe("sinkronisasi dua perangkat", () => {
  const phone = new IstiqamahDB("phone");
  const laptop = new IstiqamahDB("laptop");

  it("HP: buat data, unggah vault, push terenkripsi", async () => {
    setDb(phone);
    await ensureSeedHabits();
    const { vault, masterKey } = await createVault(PASS, 100_000);
    await getDb().vault.put({ key: "vault", ...vault });
    keyring.set(masterKey);
    await saveSettings({ hijri_offset: 1, local_latitude: -7.25, local_longitude: 112.75 });
    await upsertIbadahLog({ habit: DEFAULT_HABITS[0], log_date: "2026-12-15", hijri_date: "1448-07-06", execution_status: "JAMAAH_MASJID", khusyuk_rating: 5 });
    await saveJournal({ entry_type: "MUHASABAH_MALAM", content: { title: "Malam ini", body: "Alhamdulillah subuh berjamaah" } });

    expect((await reconcileVault()).status).toBe("UPLOADED");
    const r = await syncNow();
    expect(r.pushed).toBe(3);
    expect(r.remaining).toBe(0);
  });

  it("server & jaringan tidak pernah melihat isi data maupun lokasi", async () => {
    const all = wire.join("\n") + JSON.stringify((await pg.query("SELECT * FROM sync_records")).rows);
    for (const secret of ["JAMAAH_MASJID", "Alhamdulillah", "subuh berjamaah", "hijri_offset", "-7.25", "112.75", PASS]) {
      expect(all).not.toContain(secret);
    }
  });

  it("Laptop: masuk, unduh vault, buka dengan passphrase, pull & dekripsi", async () => {
    keyring.lock();
    setDb(laptop);
    await ensureSeedHabits();
    expect((await reconcileVault()).status).toBe("DOWNLOADED");
    const v = (await getDb().vault.get("vault"))!;
    keyring.set(await unlockVault(v, PASS));
    const r = await syncNow();
    expect(r.pulled).toBe(3);
    const s = await getSettings();
    expect(s.hijri_offset).toBe(1);
    expect(s.local_latitude).toBe(-6.1754); // lokasi HP tidak ikut pindah
    const log = (await getDb().ibadah_logs.toArray())[0];
    expect(log).toMatchObject({ execution_status: "JAMAAH_MASJID", khusyuk_rating: 5, family_profile_id: "" });
    const j = (await getDb().tadabbur_journals.toArray())[0];
    expect((await readJournal(j)).body).toBe("Alhamdulillah subuh berjamaah");
  });

  it("edit di laptop sampai ke HP; konflik diselesaikan dengan versi server", async () => {
    const habit = DEFAULT_HABITS[0];
    await upsertIbadahLog({ habit, log_date: "2026-12-15", hijri_date: "h", execution_status: "AWAL_WAKTU" });
    await syncNow();

    // HP mengedit record yang sama TANPA pull dulu → konflik
    setDb(phone);
    await upsertIbadahLog({ habit, log_date: "2026-12-15", hijri_date: "h", execution_status: "MUNFARID" });
    const r = await syncNow();
    expect(r.conflicts).toBe(1);
    const log = (await getDb().ibadah_logs.toArray())[0];
    expect(log.execution_status).toBe("AWAL_WAKTU");
  });

  it("passphrase salah tidak bisa membuka vault akun", async () => {
    const v = (await getDb().vault.get("vault"))!;
    await expect(unlockVault(v, "tebakan-salah")).rejects.toThrow();
  });
});
