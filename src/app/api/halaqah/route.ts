import { body, handler } from "@/server/http";
import { createCircle, myCircles } from "@/server/services/halaqah";

export const GET = handler(async (ctx) => ({ circles: await myCircles(ctx.db, ctx.requireUser()) }));
export const POST = handler(async (ctx) => createCircle(ctx.db, ctx.requireUser(), (await body(ctx.req)).name));
