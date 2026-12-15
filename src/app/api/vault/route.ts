import { body, handler } from "@/server/http";
import { getVault, putVault } from "@/server/services/auth";

export const GET = handler(async (ctx) => ({ vault: await getVault(ctx.db, ctx.requireUser()) }));
export const PUT = handler(async (ctx) => {
  const b = await body(ctx.req);
  await putVault(ctx.db, ctx.requireUser(), b.vault, { replace: b.replace === true });
  return { ok: true };
});
