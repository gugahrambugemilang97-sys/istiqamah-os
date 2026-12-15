import { body, handler } from "@/server/http";
import { recordSignals } from "@/server/services/halaqah";

export const POST = handler(async (ctx) => {
  const b = await body(ctx.req);
  return recordSignals(ctx.db, ctx.requireUser(), b.date, b.prayers);
});
