/**
 * Daily challenges: one row per day and difficulty the student finished.
 * Only completions are stored; a skipped day leaves no trace and costs nothing.
 */
export const migration020 = `
CREATE TABLE IF NOT EXISTS daily_challenges (
  day TEXT NOT NULL,
  difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
  score REAL NOT NULL CHECK (score BETWEEN 0 AND 1),
  items INTEGER NOT NULL CHECK (items > 0),
  duration_ms INTEGER,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (day, difficulty)
);
CREATE INDEX IF NOT EXISTS idx_daily_challenges_time ON daily_challenges(completed_at);
`;
