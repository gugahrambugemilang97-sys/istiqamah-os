import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getServerDb, type Db } from "./db";
import { HttpError, unauthorized } from "./errors";
import { ensureSchema } from "./migrate";
import { resolveSession, SESSION_DAYS } from "./services/auth";

export const SESSION_COOKIE = "iq_session";

export interface Ctx {
  db: Db;
  req: Request;
  /** user id bila sesi valid */
  userId: string | null;
  token: string | null;
  requireUser(): string;
}

/**
 * Pembungkus Route Handler: memastikan cloud terkonfigurasi & skema terpasang,
 * menolak permintaan lintas situs (CSRF), dan memetakan HttpError ke JSON.
 */
export function handler(fn: (ctx: Ctx) => Promise<unknown>) {
  return async (req: Request, extra?: unknown) => {
    try {
      const db = await getServerDb();
      if (!db) return NextResponse.json({ error: "Sinkronisasi cloud belum dikonfigurasi (DATABASE_URL)" }, { status: 503 });
      if (req.method !== "GET") {
        const ct = req.headers.get("content-type") ?? "";
        const origin = req.headers.get("origin");
        if (!ct.includes("application/json")) throw new HttpError(415, "Content-Type harus application/json");
        if (origin && new URL(origin).host !== new URL(req.url).host) throw new HttpError(403, "Origin tidak diizinkan");
      }
      await ensureSchema(db);
      const token = (await cookies()).get(SESSION_COOKIE)?.value ?? null;
      const userId = await resolveSession(db, token);
      const ctx: Ctx = {
        db,
        req,
        userId,
        token,
        requireUser() {
          if (!userId) throw unauthorized();
          return userId;
        },
      };
      void extra;
      const out = await fn(ctx);
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error(e);
      return NextResponse.json({ error: "Terjadi kesalahan server" }, { status: 500 });
    }
  };
}

export async function body(req: Request): Promise<Record<string, unknown>> {
  try {
    const b = await req.json();
    return b && typeof b === "object" ? b : {};
  } catch {
    throw new HttpError(400, "JSON tidak valid");
  }
}

export function withSession(res: NextResponse, token: string, expires: Date) {
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires,
  });
  return res;
}

export function clearSession(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}

export { SESSION_DAYS };
