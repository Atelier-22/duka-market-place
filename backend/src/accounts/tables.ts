import { txQuery, withTransaction } from '../seller/db';

const TABLES = `
SET LOCAL lock_timeout = '15s';
CREATE OR REPLACE FUNCTION duka_phone(raw TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN raw LIKE 'deleted-%' THEN raw
    WHEN d ~ '^2560?[0-9]{9}$' THEN '256' || right(d, 9)
    WHEN d ~ '^0[0-9]{9}$' THEN '256' || right(d, 9)
    WHEN d ~ '^[37][0-9]{8}$' THEN '256' || d
    ELSE d
  END
  FROM (SELECT regexp_replace(regexp_replace(COALESCE(raw, ''), '[^0-9]', '', 'g'), '^00', '') AS d) digits
$$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS merged_into UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS merged_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_lost_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS sessions_valid_from TIMESTAMPTZ;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_phone_role_key;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_role_key;
CREATE INDEX IF NOT EXISTS idx_users_duka_phone ON users (duka_phone(phone));
CREATE INDEX IF NOT EXISTS idx_users_merged_into ON users (merged_into) WHERE merged_into IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_confirmed_phone_key ON users (duka_phone(phone)) WHERE phone_verified_at IS NOT NULL AND merged_into IS NULL;

CREATE TABLE IF NOT EXISTS account_codes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose    VARCHAR(12) NOT NULL CHECK (purpose IN ('confirm', 'reset', 'join')),
  phone      TEXT NOT NULL,
  user_id    UUID REFERENCES users(id) ON DELETE CASCADE,
  subject_id UUID REFERENCES users(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,
  sender     VARCHAR(20) NOT NULL,
  connection TEXT,
  attempts   INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_account_codes_phone ON account_codes (phone, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_account_codes_user ON account_codes (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_account_codes_created ON account_codes (created_at);

CREATE TABLE IF NOT EXISTS account_sessions (
  id           UUID PRIMARY KEY,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id    UUID NOT NULL,
  device       VARCHAR(80) NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_account_sessions_user ON account_sessions (user_id, last_used_at DESC);

CREATE TABLE IF NOT EXISTS account_joins (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  main_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  other_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  log        JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  undone_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_account_joins_main ON account_joins (main_id, created_at DESC);
`;

export async function ensureAccountTables(): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await withTransaction((tx) => txQuery(tx, TABLES));
      return;
    } catch (err) {
      if (attempt >= 3) throw err;
      await new Promise((resolve) => setTimeout(resolve, 2_000 * attempt));
    }
  }
}
