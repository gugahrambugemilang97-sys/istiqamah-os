import { body, handler } from "@/server/http";
import { joinCircle } from "@/server/services/halaqah";

export const POST = handler(async (ctx) => joinCircle(ctx.db, ctx.requireUser(), (await body(ctx.req)).code));
