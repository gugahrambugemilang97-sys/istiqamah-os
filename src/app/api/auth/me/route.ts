import { handler } from "@/server/http";
import { me } from "@/server/services/auth";

export const GET = handler(async (ctx) => ({ user: await me(ctx.db, ctx.requireUser()) }));
