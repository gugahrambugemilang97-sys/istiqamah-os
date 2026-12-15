import { handler } from "@/server/http";
import { aamiin } from "@/server/services/halaqah";

type P = { params: Promise<{ postId: string }> };

export async function POST(req: Request, { params }: P) {
  const { postId } = await params;
  return handler(async (ctx) => aamiin(ctx.db, ctx.requireUser(), postId))(req);
}
