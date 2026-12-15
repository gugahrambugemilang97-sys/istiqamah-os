/**
 * Lapisan akses database minimal di atas `pg` (produksi) atau PGlite (tes).
 * Setiap operasi pengguna berjalan dalam transaksi dengan peran `app_user`
 * dan `app.user_id`, sehingga Row-Level Security PostgreSQL yang menegakkan
 * isolasi data, bukan hanya kode aplikasi.
 */
export interface Queryable {
  query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

export interface Db {
  /** Transaksi sebagai pengguna (RLS aktif). */
  asUser<T>(userId: string, fn: (q: Queryable) => Promise<T>): Promise<T>;
  /** Transaksi layanan (pemilik skema). Hanya untuk auth & operasi lintas-pengguna terkontrol. */
  asSystem<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
}

type Runner = { exec: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>; release?: () => void };

export function makeDb(acquire: () => Promise<Runner>): Db {
  async function tx<T>(userId: string | null, fn: (q: Queryable) => Promise<T>): Promise<T> {
    const r = await acquire();
    const q: Queryable = {
      query: async <R,>(sql: string, params?: unknown[]) => (await r.exec(sql, params)) as { rows: R[] },
    };
    try {
      await r.exec("BEGIN");
      if (userId) {
        await r.exec("SET LOCAL ROLE app_user");
        await r.exec("SELECT set_config('app.user_id', $1, true)", [userId]);
      }
      const out = await fn(q);
      await r.exec("COMMIT");
      return out;
    } catch (e) {
      await r.exec("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      r.release?.();
    }
  }
  return {
    asUser: (uid, fn) => tx(uid, fn),
    asSystem: (fn) => tx(null, fn),
  };
}

let cached: Db | null = null;

/** Db produksi dari DATABASE_URL, atau null bila cloud belum dikonfigurasi. */
export async function getServerDb(): Promise<Db | null> {
  if (cached) return cached;
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_MAX ?? 5), ssl: url.includes("localhost") ? undefined : { rejectUnauthorized: false } });
  cached = makeDb(async () => {
    const c = await pool.connect();
    return { exec: (sql, params) => c.query(sql, params as unknown[]), release: () => c.release() };
  });
  return cached;
}

export function setServerDb(db: Db | null) {
  cached = db;
}
