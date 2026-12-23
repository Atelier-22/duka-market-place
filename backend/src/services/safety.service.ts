import { query, queryOne } from '../db/pool';

const TABLES = `
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks(blocked_id);
CREATE TABLE IF NOT EXISTS user_reports (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id    UUID REFERENCES orders(id) ON DELETE SET NULL,
  reason      VARCHAR(40) NOT NULL,
  details     TEXT,
  status      VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_by   UUID,
  closed_at   TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_reports_status ON user_reports(status, created_at DESC);
`;

export async function ensureSafetyTables(): Promise<void> {
  try {
    await query(TABLES);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[safety] could not prepare the block and report tables', err);
  }
}

export async function blockState(userId: string, otherId: string | null): Promise<{ byMe: boolean; byThem: boolean }> {
  if (!otherId) return { byMe: false, byThem: false };
  try {
    const row = await queryOne<{ by_me: boolean; by_them: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2) AS by_me,
              EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = $2 AND blocked_id = $1) AS by_them`,
      [userId, otherId]
    );
    return { byMe: row?.by_me ?? false, byThem: row?.by_them ?? false };
  } catch (err) {
    if ((err as { code?: string }).code === '42P01') return { byMe: false, byThem: false };
    throw err;
  }
}
