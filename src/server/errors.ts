export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const bad = (m: string) => new HttpError(400, m);
export const unauthorized = (m = "Silakan masuk terlebih dahulu") => new HttpError(401, m);
export const forbidden = (m = "Tidak diizinkan") => new HttpError(403, m);
export const notFound = (m = "Tidak ditemukan") => new HttpError(404, m);
export const conflict = (m: string) => new HttpError(409, m);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function assertUuid(v: string, what = "id"): string {
  if (!UUID_RE.test(v)) throw notFound(`${what} tidak ditemukan`);
  return v;
}
