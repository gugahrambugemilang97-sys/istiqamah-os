import { NextResponse } from "next/server";
import { clearSession, handler } from "@/server/http";
import { logout } from "@/server/services/auth";

export const POST = handler(async ({ db, token }) => {
  await logout(db, token);
  return clearSession(NextResponse.json({ ok: true }));
});
