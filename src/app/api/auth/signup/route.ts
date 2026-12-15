import { NextResponse } from "next/server";
import { body, handler, withSession } from "@/server/http";
import { signup } from "@/server/services/auth";

export const POST = handler(async ({ db, req }) => {
  const r = await signup(db, await body(req));
  return withSession(NextResponse.json({ user: r.user }), r.token, r.expires);
});
