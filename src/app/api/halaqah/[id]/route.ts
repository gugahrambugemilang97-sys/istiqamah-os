import { body, handler } from "@/server/http";
import { leaveCircle, setSharing, summary } from "@/server/services/halaqah";

type P = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: P) {
  const { id } = await params;
  return handler(async (ctx) => summary(ctx.db, ctx.requireUser(), id, new URL(ctx.req.url).searchParams.get("date")))(req);
}
export async function PATCH(req: Request, { params }: P) {
  const { id } = await params;
  return handler(async (ctx) => {
    await setSharing(ctx.db, ctx.requireUser(), id, (await body(ctx.req)).share === true);
    return { ok: true };
  })(req);
}
export async function DELETE(req: Request, { params }: P) {
  const { id } = await params;
  return handler(async (ctx) => {
    await leaveCircle(ctx.db, ctx.requireUser(), id);
    return { ok: true };
  })(req);
}
