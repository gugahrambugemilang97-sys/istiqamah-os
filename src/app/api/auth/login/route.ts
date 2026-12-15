import { NextResponse } from "next/server";
import { body, handler, withSession } from "@/server/http";
import { login } from "@/server/services/auth";

export const POST = handler(async ({ db, req }) => {
  const r = await login(db, await body(req));
  return withSession(NextResponse.json({ user: r.user }), r.token, r.expires);
});
