import { NextResponse } from "next/server";

/**
 * Endpoint sinkronisasi (Fase 1: stub tanpa persistensi).
 * Kontrak sudah final agar klien tidak berubah saat backend Postgres + RLS
 * dipasang di Fase 3: server men-deduplikasi berdasarkan `idempotency_key`
 * dan menolak versi lama (`sync_version` <= versi tersimpan) sebagai konflik.
 */
export async function POST(req: Request) {
  let body: { changes?: { idempotency_key?: unknown; table?: unknown; payload?: unknown }[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON tidak valid" }, { status: 400 });
  }
  if (!Array.isArray(body.changes) || body.changes.length > 50) {
    return NextResponse.json({ error: "changes wajib array maks. 50" }, { status: 400 });
  }
  const acked = body.changes
    .map((c) => c.idempotency_key)
    .filter((k): k is string => typeof k === "string" && k.length <= 200);
  return NextResponse.json({ acked, conflicts: [], persisted: false });
}
