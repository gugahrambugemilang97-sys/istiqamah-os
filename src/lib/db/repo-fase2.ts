import { getDb } from "./schema";
import { LOCAL_USER_ID, mutate } from "./repo";
import { uuid } from "../uuid";
import { decryptString, encryptString, keyring } from "../crypto/e2ee";
import { mutasyabihatFor } from "../quran/mutasyabihat";
import { newCardFields, review, type ReviewGrade } from "../quran/srs";
import { validateRange } from "../quran/surahs";
import { haulDueDate, type ZakatAssetDetail } from "../zakat/calc";
import type {
  DateKey,
  HabitDefinition,
  JournalContent,
  JournalType,
  TadabburJournal,
  TahfidzSrsCard,
  ZakatPortfolio,
} from "../types";

const nowIso = () => new Date().toISOString();

function requireKey(): CryptoKey {
  const k = keyring.get();
  if (!k) throw new Error("Buka kunci privasi dulu (Pengaturan → Kunci privasi)");
  return k;
}

/* ---------------- Habit ---------------- */

export async function setHabitActive(h: HabitDefinition, is_active: boolean) {
  if (h.category === "FARDHU" && !is_active) throw new Error("Shalat fardhu tidak dapat dinonaktifkan");
  return mutate<HabitDefinition>("habit_definitions", h.id, { ...h, is_active });
}

export async function createCustomHabit(title: string, weight = 3): Promise<HabitDefinition> {
  const t = title.trim();
  if (!t) throw new Error("Judul habit wajib diisi");
  if (t.length > 120) throw new Error("Judul habit maksimal 120 karakter");
  const id = uuid();
  return mutate<HabitDefinition>("habit_definitions", id, {
    id,
    user_id: LOCAL_USER_ID,
    category: "CUSTOM",
    code: `CUSTOM_${id.slice(0, 8).toUpperCase()}`,
    title: t,
    anchor_prayer: null,
    weight_score: Math.max(1, Math.min(10, Math.round(weight))),
    is_exempt_during_haid: false,
    is_active: true,
    sync_version: 0,
    deleted_at: null,
  });
}

/* ---------------- Tahfidz SRS ---------------- */

export async function addTahfidzCard(surah: number, ayah_start: number, ayah_end: number, now = new Date()) {
  const err = validateRange(surah, ayah_start, ayah_end);
  if (err) throw new Error(err);
  const id = uuid();
  const refs = mutasyabihatFor(surah, ayah_start, ayah_end).flatMap((g) => g.others);
  return mutate<TahfidzSrsCard>("tahfidz_srs_cards", id, {
    id,
    user_id: LOCAL_USER_ID,
    surah_number: surah,
    ayah_start,
    ayah_end,
    mutasyabihat_refs: refs,
    ...newCardFields(now),
    sync_version: 0,
    deleted_at: null,
  });
}

export async function reviewTahfidzCard(card: TahfidzSrsCard, grade: ReviewGrade, now = new Date()) {
  return mutate<TahfidzSrsCard>("tahfidz_srs_cards", card.id, { ...card, ...review(card, grade, now) });
}

export async function deleteTahfidzCard(card: TahfidzSrsCard) {
  return mutate<TahfidzSrsCard>("tahfidz_srs_cards", card.id, card, "DELETE");
}

/* ---------------- Jurnal (E2EE) ---------------- */

const journalAad = (id: string) => `tadabbur_journals:${id}:encrypted_content`;

export async function saveJournal(input: {
  id?: string;
  entry_type: JournalType;
  content: JournalContent;
  surah_number?: number | null;
  ayah_number?: number | null;
}): Promise<TadabburJournal> {
  const key = requireKey();
  if (!input.content.title.trim() && !input.content.body.trim()) throw new Error("Jurnal masih kosong");
  if (input.surah_number != null) {
    const err = validateRange(input.surah_number, input.ayah_number ?? 1, input.ayah_number ?? 1);
    if (err) throw new Error(err);
  }
  const id = input.id ?? uuid();
  const prev = input.id ? await getDb().tadabbur_journals.get(id) : undefined;
  const sealed = await encryptString(key, JSON.stringify(input.content), journalAad(id));
  return mutate<TadabburJournal>("tadabbur_journals", id, {
    id,
    user_id: LOCAL_USER_ID,
    entry_type: input.entry_type,
    surah_number: input.surah_number ?? null,
    ayah_number: input.ayah_number ?? null,
    encrypted_content: sealed.ciphertext,
    iv: sealed.iv,
    converted_habit_id: prev?.converted_habit_id ?? null,
    sync_version: prev?.sync_version ?? 0,
    deleted_at: null,
  });
}

export async function readJournal(j: TadabburJournal): Promise<JournalContent> {
  const key = requireKey();
  return JSON.parse(await decryptString(key, { ciphertext: j.encrypted_content, iv: j.iv }, journalAad(j.id)));
}

export async function deleteJournal(j: TadabburJournal) {
  return mutate<TadabburJournal>("tadabbur_journals", j.id, j, "DELETE");
}

/** 1-Click Convert to Habit: poin ilmu menjadi target amal harian. */
export async function convertJournalToHabit(j: TadabburJournal, habitTitle: string) {
  if (j.converted_habit_id) throw new Error("Jurnal ini sudah diubah menjadi habit");
  const habit = await createCustomHabit(habitTitle);
  await mutate<TadabburJournal>("tadabbur_journals", j.id, { ...j, converted_habit_id: habit.id });
  return habit;
}

/* ---------------- Zakat (E2EE) ---------------- */

const zakatAad = (id: string) => `zakat_portfolios:${id}:encrypted_amount`;

export async function saveZakatAsset(input: {
  id?: string;
  asset_type: ZakatPortfolio["asset_type"];
  detail: ZakatAssetDetail;
  nisab_reached_date?: DateKey | null;
}): Promise<ZakatPortfolio> {
  const key = requireKey();
  for (const v of [input.detail.amount, input.detail.gold_grams, input.detail.silver_grams, input.detail.liabilities]) {
    if (v != null && (!Number.isFinite(v) || v < 0)) throw new Error("Nilai harus angka ≥ 0");
  }
  const id = input.id ?? uuid();
  const prev = input.id ? await getDb().zakat_portfolios.get(id) : undefined;
  const sealed = await encryptString(key, JSON.stringify(input.detail), zakatAad(id));
  const nisab = input.nisab_reached_date ?? null;
  return mutate<ZakatPortfolio>("zakat_portfolios", id, {
    id,
    user_id: LOCAL_USER_ID,
    asset_type: input.asset_type,
    encrypted_amount: sealed.ciphertext,
    iv: sealed.iv,
    nisab_reached_date: nisab,
    next_haul_due_date: nisab ? haulDueDate(nisab) : null,
    is_paid_current_cycle: prev?.is_paid_current_cycle ?? false,
    updated_at: nowIso(),
    sync_version: prev?.sync_version ?? 0,
    deleted_at: null,
  });
}

export async function readZakatAsset(z: ZakatPortfolio): Promise<ZakatAssetDetail> {
  const key = requireKey();
  return JSON.parse(await decryptString(key, { ciphertext: z.encrypted_amount, iv: z.iv }, zakatAad(z.id)));
}

/** Tandai zakat siklus ini lunas dan mulai haul baru dari tanggal bayar. */
export async function markZakatPaid(z: ZakatPortfolio, paidOn: DateKey) {
  return mutate<ZakatPortfolio>("zakat_portfolios", z.id, {
    ...z,
    is_paid_current_cycle: true,
    nisab_reached_date: paidOn,
    next_haul_due_date: haulDueDate(paidOn),
    updated_at: nowIso(),
  });
}

export async function deleteZakatAsset(z: ZakatPortfolio) {
  return mutate<ZakatPortfolio>("zakat_portfolios", z.id, z, "DELETE");
}
