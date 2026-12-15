import { body, handler } from "@/server/http";
import { push, validateChanges } from "@/server/services/sync";

/** Push delta terenkripsi (amplop AES-GCM; server tidak bisa membaca isinya). */
export const POST = handler(async (ctx) => push(ctx.db, ctx.requireUser(), validateChanges(await body(ctx.req))));
