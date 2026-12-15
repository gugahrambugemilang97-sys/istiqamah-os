import { handler } from "@/server/http";
import { pull } from "@/server/services/sync";

export const GET = handler(async (ctx) => {
  const since = Number(new URL(ctx.req.url).searchParams.get("since") ?? 0);
  return pull(ctx.db, ctx.requireUser(), since);
});
