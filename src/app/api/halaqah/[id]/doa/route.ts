import { body, handler } from "@/server/http";
import { listDoa, postDoa } from "@/server/services/halaqah";

type P = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: P) {
  const { id } = await params;
  return handler(async (ctx) => ({ posts: await listDoa(ctx.db, ctx.requireUser(), id) }))(req);
}
export async function POST(req: Request, { params }: P) {
  const { id } = await params;
  return handler(async (ctx) => {
    const b = await body(ctx.req);
    return postDoa(ctx.db, ctx.requireUser(), id, b.content, b.anonymous !== false);
  })(req);
}
