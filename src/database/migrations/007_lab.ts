/**
 * Lab: saved experiments (a validated visualisation schema stored as JSON)
 * and Prediction Lab records. Both are standalone; nothing references them.
 */
export const migration007 = `
CREATE TABLE IF NOT EXISTS lab_experiments (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  schema TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lab_experiments_updated ON lab_experiments(updated_at DESC);

CREATE TABLE IF NOT EXISTS lab_predictions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  params TEXT NOT NULL,
  prediction TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL,
  correct INTEGER NOT NULL DEFAULT 0 CHECK (correct IN (0, 1)),
  explanation TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lab_predictions_kind ON lab_predictions(kind, created_at DESC);
`;
