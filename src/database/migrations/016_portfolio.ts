/**
 * Portfolio: work the student chooses to keep, such as a hard solution, a
 * derivation, a simulation, a project or a breakthrough. An entry may point
 * at the record it came from (source_kind + source_id); nothing depends on it.
 */
export const migration016 = `
CREATE TABLE IF NOT EXISTS portfolio_entries (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  collection TEXT NOT NULL DEFAULT '',
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  concept_id TEXT REFERENCES concepts(id) ON DELETE SET NULL,
  source_kind TEXT,
  source_id TEXT,
  occurred_at INTEGER NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_portfolio_time ON portfolio_entries(occurred_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_portfolio_source ON portfolio_entries(source_kind, source_id) WHERE source_id IS NOT NULL;
`;
