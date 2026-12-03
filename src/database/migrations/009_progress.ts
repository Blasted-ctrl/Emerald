/**
 * Progression: quests, achievement unlocks, the Facets wallet and earned
 * cosmetics. XP and rank are not stored: they are recomputed from real
 * study activity (sessions, reviews, exam attempts), so deleting or editing
 * that activity can never leave a stale score behind.
 */
export const migration009 = `
CREATE TABLE IF NOT EXISTS quests (
  id TEXT PRIMARY KEY NOT NULL,
  period TEXT NOT NULL CHECK (period IN ('daily', 'weekly')),
  period_start INTEGER NOT NULL,
  kind TEXT NOT NULL,
  target INTEGER NOT NULL CHECK (target > 0),
  -- The suggested target; lowering below it lowers the reward.
  suggested INTEGER NOT NULL CHECK (suggested > 0),
  reward INTEGER NOT NULL CHECK (reward >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'dismissed')),
  completed_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (period, period_start, kind)
);
CREATE INDEX IF NOT EXISTS idx_quests_period ON quests(period, period_start);

CREATE TABLE IF NOT EXISTS achievement_unlocks (
  id TEXT PRIMARY KEY NOT NULL,
  unlocked_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS wallet_ledger (
  id TEXT PRIMARY KEY NOT NULL,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('quest', 'achievement', 'purchase')),
  ref TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (reason, ref)
);

CREATE TABLE IF NOT EXISTS inventory (
  item_id TEXT PRIMARY KEY NOT NULL,
  acquired_at INTEGER NOT NULL
);
`;
