import { beforeEach, describe, expect, it } from "vitest";
import { createVault, decryptString, encryptString, keyring, unlockVault } from "@/lib/crypto/e2ee";
import { IstiqamahDB, setDb, getDb } from "@/lib/db/schema";
import {
  activeUdzur,
  addTask,
  endUdzur,
  readUdzurNote,
  saveSettings,
  startUdzur,
  upsertIbadahLog,
} from "@/lib/db/repo";
import { backoffMs, flushOutbox, type SyncTransport } from "@/lib/sync/outbox";
import { DEFAULT_HABITS, ensureSeedHabits } from "@/lib/habits/seed";

const FAST = 1_000; // iterasi rendah khusus tes agar cepat

describe("E2EE Web Crypto", () => {
  it("round-trip AES-256-GCM dan IV unik", async () => {
    const { masterKey } = await createVault("passphrase-kuat", FAST);
    const a = await encryptString(masterKey, "catatan rahasia");
    const b = await encryptString(masterKey, "catatan rahasia");
    expect(a.ciphertext).not.toBe(b.ciphertext);
    expect(a.iv).not.toBe(b.iv);
    expect(await decryptString(masterKey, a)).toBe("catatan rahasia");
  });

  it("vault dapat dibuka dengan passphrase benar dan menolak yang salah", async () => {
    const { vault, masterKey } = await createVault("passphrase-kuat", FAST);
    const sealed = await encryptString(masterKey, "zakat: 12.500.000");
    const reopened = await unlockVault(vault, "passphrase-kuat");
    expect(await decryptString(reopened, sealed)).toBe("zakat: 12.500.000");
    await expect(unlockVault(vault, "salah-total")).rejects.toThrow("Passphrase salah");
  });

  it("AAD mengikat ciphertext pada record: dipindah ke record lain gagal didekripsi", async () => {
    const { masterKey } = await createVault("passphrase-kuat", FAST);
    const s = await encryptString(masterKey, "x", "udzur_cycles:A:encrypted_notes");
    await expect(decryptString(masterKey, s, "udzur_cycles:B:encrypted_notes")).rejects.toThrow();
  });

  it("vault tidak menyimpan passphrase maupun kunci mentah", async () => {
    const { vault } = await createVault("passphrase-kuat", FAST);
    expect(JSON.stringify(vault)).not.toContain("passphrase-kuat");
    expect(vault.iterations).toBe(FAST);
  });

  it("passphrase terlalu pendek ditolak", async () => {
    await expect(createVault("pendek")).rejects.toThrow();
  });
});

describe("Dexie + Outbox", () => {
  beforeEach(async () => {
    const db = new IstiqamahDB(`test-${Math.random()}`);
    setDb(db);
    await ensureSeedHabits();
    keyring.lock();
  });

  const subuh = DEFAULT_HABITS[0];

  it("setiap mutasi menulis outbox dalam transaksi yang sama", async () => {
    await upsertIbadahLog({ habit: subuh, log_date: "2026-12-14", hijri_date: "1448-07-05", execution_status: "AWAL_WAKTU" });
    const db = getDb();
    expect(await db.ibadah_logs.count()).toBe(1);
    const ob = await db.outbox.toArray();
    expect(ob).toHaveLength(1);
    expect(ob[0].table).toBe("ibadah_logs");
    expect(ob[0].payload.family_profile_id).toBeNull(); // dipetakan ke NULL untuk Postgres
  });

  it("upsert log pada (habit, tanggal) yang sama memperbarui record & menaikkan sync_version", async () => {
    const a = await upsertIbadahLog({ habit: subuh, log_date: "2026-12-14", hijri_date: "h", execution_status: "MUNFARID" });
    const b = await upsertIbadahLog({ habit: subuh, log_date: "2026-12-14", hijri_date: "h", execution_status: "JAMAAH_MASJID", khusyuk_rating: 4 });
    expect(b.id).toBe(a.id);
    expect(b.idempotency_key).toBe(a.idempotency_key);
    expect(b.sync_version).toBe(a.sync_version + 1);
    expect(await getDb().ibadah_logs.count()).toBe(1);
    expect(await getDb().outbox.count()).toBe(2);
  });

  it("khusyuk rating di luar 1–5 ditolak", async () => {
    await expect(
      upsertIbadahLog({ habit: subuh, log_date: "2026-12-14", hijri_date: "h", execution_status: "MUNFARID", khusyuk_rating: 9 }),
    ).rejects.toThrow();
  });

  it("koordinat lokal tidak pernah masuk payload sync", async () => {
    await saveSettings({ local_latitude: -7.25, local_longitude: 112.75, hijri_offset: 1 });
    const [e] = await getDb().outbox.toArray();
    expect(e.payload).not.toHaveProperty("local_latitude");
    expect(e.payload).not.toHaveProperty("local_longitude");
    expect(e.payload.hijri_offset).toBe(1);
    await expect(saveSettings({ hijri_offset: 3 })).rejects.toThrow();
  });

  it("flush: ack menghapus entri, kegagalan dijadwalkan ulang dengan backoff", async () => {
    await addTask({ title: "Review PR", task_date: "2026-12-14", anchor_block: "DHUHR_ASR", offset_minutes: 15, duration_minutes: 45 });
    await addTask({ title: "Deep work", task_date: "2026-12-14", anchor_block: "DHUHA_DHUHR", offset_minutes: 0, duration_minutes: 90 });

    const failing: SyncTransport = { push: async () => { throw new Error("offline"); } };
    const r1 = await flushOutbox(failing, 1_000);
    expect(r1.failed).toBe(2);
    const pending = await getDb().outbox.toArray();
    expect(pending.every((e) => e.attempts === 1 && e.next_attempt_at === 1_000 + backoffMs(1))).toBe(true);

    // Belum waktunya retry → tidak dikirim
    const seen: string[] = [];
    const ok: SyncTransport = { push: async (b) => { seen.push(...b.map((e) => e.idempotency_key)); return { acked: b.map((e) => e.idempotency_key) }; } };
    expect((await flushOutbox(ok, 1_500)).pushed).toBe(0);
    const r2 = await flushOutbox(ok, 1_000 + backoffMs(1));
    expect(r2.pushed).toBe(2);
    expect(r2.remaining).toBe(0);
    // urutan kausal FIFO
    expect(seen).toEqual(pending.map((e) => e.idempotency_key));
  });

  it("ack parsial hanya menghapus yang diterima", async () => {
    await addTask({ title: "A", task_date: "2026-12-14", anchor_block: "AFTER_ISHA", offset_minutes: 15, duration_minutes: 30 });
    await addTask({ title: "B", task_date: "2026-12-14", anchor_block: "AFTER_ISHA", offset_minutes: 15, duration_minutes: 30 });
    const partial: SyncTransport = { push: async (b) => ({ acked: [b[0].idempotency_key] }) };
    const r = await flushOutbox(partial);
    expect(r.pushed).toBe(1);
    expect(r.remaining).toBe(1);
  });

  it("catatan udzur terenkripsi; butuh kunci terbuka", async () => {
    await expect(startUdzur("HAID", "2026-12-10", "catatan")).rejects.toThrow();
    const { masterKey } = await createVault("passphrase-kuat", FAST);
    keyring.set(masterKey);
    const c = await startUdzur("HAID", "2026-12-10", "nyeri ringan hari ke-1");
    expect(c.encrypted_notes).toBeTruthy();
    expect(c.encrypted_notes).not.toContain("nyeri");
    const ob = await getDb().outbox.toArray();
    expect(JSON.stringify(ob)).not.toContain("nyeri");
    expect(await readUdzurNote(c)).toBe("nyeri ringan hari ke-1");
    expect((await activeUdzur("2026-12-14"))?.id).toBe(c.id);
    await endUdzur(c, "2026-12-15");
    expect(await activeUdzur("2026-12-16")).toBeUndefined();
  });
});
