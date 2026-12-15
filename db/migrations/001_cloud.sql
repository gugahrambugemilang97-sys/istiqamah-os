-- Istiqamah OS · Fase 3 · Skema cloud (PostgreSQL 16+)
--
-- Prinsip zero-knowledge: data ibadah, tugas, jurnal, zakat, udzur, dan pengaturan
-- disinkronkan sebagai AMPLOP TERENKRIPSI (sync_records). Server hanya melihat
-- nama tabel, id record, versi, dan ciphertext; tidak pernah isi datanya.
-- Data yang memang harus dibaca server (akun, langganan, Halaqah, Doa Wall)
-- disimpan relasional dan dilindungi Row-Level Security.
--
-- Aplikasi menjalankan query pengguna dengan `SET LOCAL ROLE app_user` dan
-- `set_config('app.user_id', <uuid>, true)`; kebijakan RLS memakai current_app_user().

DO $$ BEGIN
  CREATE ROLE app_user NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT app_user TO CURRENT_USER;

CREATE OR REPLACE FUNCTION current_app_user() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL CHECK (email = lower(email)),
    password_hash TEXT NOT NULL,
    full_name VARCHAR(120) NOT NULL,
    gender VARCHAR(10) CHECK (gender IN ('MALE', 'FEMALE')),
    -- Vault (JSON): master key terbungkus passphrase. Server tidak bisa membukanya.
    encrypted_master_key TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, -- SHA-256 dari token cookie; token mentah tidak disimpan
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

CREATE TABLE IF NOT EXISTS subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tier VARCHAR(30) NOT NULL CHECK (tier IN ('FREE', 'PRO', 'PRO_WAKAF', 'SCHOLARSHIP_GRANTED')),
    status VARCHAR(20) NOT NULL CHECK (status IN ('ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED')),
    sponsored_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    current_period_end TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE SEQUENCE IF NOT EXISTS sync_seq;

CREATE TABLE IF NOT EXISTS sync_records (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    table_name VARCHAR(40) NOT NULL,
    record_id VARCHAR(64) NOT NULL,
    version BIGINT NOT NULL,
    ciphertext TEXT NOT NULL,
    iv VARCHAR(64) NOT NULL,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    server_seq BIGINT NOT NULL DEFAULT nextval('sync_seq'),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, table_name, record_id)
);
CREATE INDEX IF NOT EXISTS sync_records_pull_idx ON sync_records(user_id, server_seq);

CREATE TABLE IF NOT EXISTS sync_receipts (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    idempotency_key VARCHAR(200) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS halaqah_circles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    invite_code VARCHAR(12) UNIQUE NOT NULL,
    max_members SMALLINT NOT NULL DEFAULT 7 CHECK (max_members BETWEEN 2 AND 7),
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS halaqah_members (
    circle_id UUID NOT NULL REFERENCES halaqah_circles(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    share_anonymous_stats BOOLEAN NOT NULL DEFAULT TRUE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (circle_id, user_id)
);

-- Sinyal "sudah menunaikan" per shalat. Tidak pernah bisa dibaca anggota lain;
-- hanya agregat lewat fungsi halaqah_summary().
CREATE TABLE IF NOT EXISTS halaqah_signals (
    circle_id UUID NOT NULL REFERENCES halaqah_circles(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    signal_date DATE NOT NULL,
    prayer VARCHAR(10) NOT NULL CHECK (prayer IN ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')),
    PRIMARY KEY (circle_id, user_id, signal_date, prayer)
);

CREATE TABLE IF NOT EXISTS doa_wall_posts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    circle_id UUID REFERENCES halaqah_circles(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    is_anonymous BOOLEAN NOT NULL DEFAULT TRUE,
    content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 500),
    aamiin_count INT NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS doa_wall_circle_idx ON doa_wall_posts(circle_id, created_at DESC);

CREATE TABLE IF NOT EXISTS doa_aamiin (
    post_id UUID NOT NULL REFERENCES doa_wall_posts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (post_id, user_id)
);

-- ---------------- Row-Level Security ----------------
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE halaqah_circles ENABLE ROW LEVEL SECURITY;
ALTER TABLE halaqah_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE halaqah_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE doa_wall_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE doa_aamiin ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY; -- tanpa policy: app_user tidak bisa membaca sesi sama sekali

CREATE OR REPLACE FUNCTION is_circle_member(c UUID) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM halaqah_members WHERE circle_id = c AND user_id = current_app_user())
$$;

DROP POLICY IF EXISTS users_self ON users;
CREATE POLICY users_self ON users USING (id = current_app_user()) WITH CHECK (id = current_app_user());
DROP POLICY IF EXISTS subs_self ON subscriptions;
CREATE POLICY subs_self ON subscriptions FOR SELECT USING (user_id = current_app_user());
DROP POLICY IF EXISTS sync_self ON sync_records;
CREATE POLICY sync_self ON sync_records USING (user_id = current_app_user()) WITH CHECK (user_id = current_app_user());
DROP POLICY IF EXISTS receipts_self ON sync_receipts;
CREATE POLICY receipts_self ON sync_receipts USING (user_id = current_app_user()) WITH CHECK (user_id = current_app_user());
DROP POLICY IF EXISTS circles_member ON halaqah_circles;
CREATE POLICY circles_member ON halaqah_circles FOR SELECT USING (is_circle_member(id));
-- Anggota hanya melihat baris keanggotaannya sendiri: identitas anggota lain tersembunyi.
DROP POLICY IF EXISTS members_self ON halaqah_members;
CREATE POLICY members_self ON halaqah_members USING (user_id = current_app_user()) WITH CHECK (user_id = current_app_user());
DROP POLICY IF EXISTS signals_self ON halaqah_signals;
CREATE POLICY signals_self ON halaqah_signals USING (user_id = current_app_user()) WITH CHECK (user_id = current_app_user() AND is_circle_member(circle_id));
DROP POLICY IF EXISTS doa_read ON doa_wall_posts;
CREATE POLICY doa_read ON doa_wall_posts FOR SELECT USING (is_circle_member(circle_id) AND expires_at > NOW());
DROP POLICY IF EXISTS doa_write ON doa_wall_posts;
CREATE POLICY doa_write ON doa_wall_posts FOR INSERT WITH CHECK (author_id = current_app_user() AND is_circle_member(circle_id));
DROP POLICY IF EXISTS doa_delete ON doa_wall_posts;
CREATE POLICY doa_delete ON doa_wall_posts FOR DELETE USING (author_id = current_app_user());
DROP POLICY IF EXISTS aamiin_self ON doa_aamiin;
CREATE POLICY aamiin_self ON doa_aamiin USING (user_id = current_app_user()) WITH CHECK (user_id = current_app_user());

GRANT SELECT, UPDATE ON users TO app_user;
GRANT SELECT ON subscriptions TO app_user;
GRANT SELECT, INSERT, UPDATE ON sync_records TO app_user;
GRANT SELECT, INSERT ON sync_receipts TO app_user;
GRANT USAGE ON SEQUENCE sync_seq TO app_user;
GRANT SELECT ON halaqah_circles TO app_user;
GRANT SELECT, UPDATE, DELETE ON halaqah_members TO app_user;
GRANT SELECT, INSERT, DELETE ON halaqah_signals TO app_user;
GRANT SELECT, INSERT, DELETE ON doa_wall_posts TO app_user;
GRANT SELECT, INSERT ON doa_aamiin TO app_user;

-- Agregat anonim Halaqah. Disembunyikan bila anggota yang berbagi < 3
-- (agar status individu tidak bisa ditebak).
CREATE OR REPLACE FUNCTION halaqah_summary(c UUID, d DATE)
RETURNS TABLE (member_count INT, sharing_count INT, fajr INT, dhuhr INT, asr INT, maghrib INT, isha INT, hidden BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE mc INT; sc INT;
BEGIN
  IF NOT is_circle_member(c) THEN RAISE EXCEPTION 'bukan anggota' USING ERRCODE = '42501'; END IF;
  SELECT count(*), count(*) FILTER (WHERE share_anonymous_stats) INTO mc, sc FROM halaqah_members WHERE circle_id = c;
  IF sc < 3 THEN
    RETURN QUERY SELECT mc, sc, NULL::INT, NULL::INT, NULL::INT, NULL::INT, NULL::INT, TRUE;
    RETURN;
  END IF;
  RETURN QUERY
  SELECT mc, sc,
    count(*) FILTER (WHERE s.prayer = 'fajr')::INT,
    count(*) FILTER (WHERE s.prayer = 'dhuhr')::INT,
    count(*) FILTER (WHERE s.prayer = 'asr')::INT,
    count(*) FILTER (WHERE s.prayer = 'maghrib')::INT,
    count(*) FILTER (WHERE s.prayer = 'isha')::INT,
    FALSE
  FROM halaqah_signals s
  JOIN halaqah_members m ON m.circle_id = s.circle_id AND m.user_id = s.user_id AND m.share_anonymous_stats
  WHERE s.circle_id = c AND s.signal_date = d;
END $$;

-- Jumlah aamiin dihitung server tanpa membuka siapa yang meng-aamiin-kan.
CREATE OR REPLACE FUNCTION doa_aamiin_refresh(p UUID) RETURNS INT
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  UPDATE doa_wall_posts SET aamiin_count = (SELECT count(*) FROM doa_aamiin WHERE post_id = p)
  WHERE id = p AND is_circle_member(circle_id)
  RETURNING aamiin_count
$$;

REVOKE ALL ON FUNCTION halaqah_summary(UUID, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION halaqah_summary(UUID, DATE) TO app_user;
GRANT EXECUTE ON FUNCTION is_circle_member(UUID) TO app_user;
GRANT EXECUTE ON FUNCTION doa_aamiin_refresh(UUID) TO app_user;
GRANT EXECUTE ON FUNCTION current_app_user() TO app_user;

-- Nama tampilan untuk doa non-anonim (hanya nama, tanpa email), terbatas pada
-- penulis yang berbagi lingkaran dengan pembaca.
CREATE OR REPLACE VIEW users_public WITH (security_barrier = true) AS
  SELECT u.id, u.full_name FROM users u
  WHERE EXISTS (
    SELECT 1 FROM halaqah_members a JOIN halaqah_members b ON a.circle_id = b.circle_id
    WHERE a.user_id = u.id AND b.user_id = current_app_user()
  );
GRANT SELECT ON users_public TO app_user;
