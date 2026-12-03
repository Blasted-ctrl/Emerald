/**
 * Learner observations: short, plain statements about how the student
 * learns, each with where it came from. They are only ever added by the
 * student, either written by hand or kept from a suggestion read from their
 * records, and can be edited, hidden from the tutor, exported or deleted.
 * A dismissed suggestion is kept as a row so it is not offered again.
 */
export const migration022 = `
CREATE TABLE IF NOT EXISTS learner_observations (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('strength', 'difficulty', 'misconception', 'habit', 'preference', 'goal')),
  statement TEXT NOT NULL CHECK (length(trim(statement)) > 0),
  evidence TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL CHECK (origin IN ('user', 'records')),
  source_key TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'dismissed')),
  share_with_tutor INTEGER NOT NULL DEFAULT 1 CHECK (share_with_tutor IN (0, 1)),
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  concept_id TEXT REFERENCES concepts(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_observations_source ON learner_observations(source_key) WHERE source_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_observations_status ON learner_observations(status, updated_at);
`;
