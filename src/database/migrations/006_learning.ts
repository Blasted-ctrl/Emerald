/**
 * Learner model, knowledge graph and mistake journal.
 *
 * - `concepts` are the units the learner model tracks. A concept may come
 *   from a course topic (at most one concept per topic) or stand alone.
 *   Like other user-created work, it survives deleting its course or topic.
 * - `concept_edges` are typed, explained connections. Symmetric types are
 *   stored with the smaller id first (see features/knowledge/model/rules).
 * - `learning_evidence` is the original record of what happened. Rows that
 *   mirror a review or an exam answer carry its id in `source_id` (unique per
 *   source and concept) so re-grading replaces them instead of adding more.
 *   Evidence keeps no foreign key to its source: deleting a practice exam
 *   does not erase what was learned from it. It is deleted with its concept,
 *   or by the person from the Knowledge screen.
 * - `mistakes` with `mistake_concepts` form the journal.
 * - `mastery_cache` holds derived estimates only. It can be dropped and
 *   rebuilt from `learning_evidence` at any time.
 *
 * Every statement is idempotent so the migration is safe to re-run if
 * version numbers are renumbered when branches merge.
 */
export const migration006 = `
CREATE TABLE IF NOT EXISTS concepts (
  id TEXT PRIMARY KEY NOT NULL,
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  topic_id TEXT REFERENCES topics(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT NOT NULL DEFAULT '',
  domain TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_concepts_course ON concepts(course_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_concepts_topic ON concepts(topic_id) WHERE topic_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_concepts_name ON concepts(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS concept_edges (
  id TEXT PRIMARY KEY NOT NULL,
  from_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN (
    'prerequisite_of', 'application_of', 'derived_from', 'equivalent_representation',
    'generalization_of', 'special_case_of', 'computational_implementation_of',
    'physical_interpretation_of', 'contrasts_with', 'commonly_confused_with')),
  explanation TEXT NOT NULL CHECK (length(trim(explanation)) > 0),
  evidence TEXT NOT NULL DEFAULT '',
  confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence BETWEEN 0 AND 1),
  origin TEXT NOT NULL DEFAULT 'user' CHECK (origin IN ('user', 'ai', 'system')),
  status TEXT NOT NULL DEFAULT 'accepted' CHECK (status IN ('suggested', 'accepted', 'rejected')),
  references_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (from_id != to_id),
  UNIQUE (from_id, to_id, type)
);
CREATE INDEX IF NOT EXISTS idx_edges_to ON concept_edges(to_id);

CREATE TABLE IF NOT EXISTS learning_evidence (
  id TEXT PRIMARY KEY NOT NULL,
  concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('flashcard_review', 'exam_answer', 'self_check', 'tutor', 'lab_prediction', 'manual')),
  source_id TEXT,
  occurred_at INTEGER NOT NULL,
  outcome REAL NOT NULL CHECK (outcome BETWEEN 0 AND 1),
  independent INTEGER NOT NULL DEFAULT 1 CHECK (independent IN (0, 1)),
  hints_used INTEGER NOT NULL DEFAULT 0 CHECK (hints_used >= 0),
  kind TEXT NOT NULL CHECK (kind IN ('recall', 'procedure', 'explanation', 'modeling', 'interpretation', 'transfer', 'strategy')),
  difficulty REAL CHECK (difficulty IS NULL OR difficulty BETWEEN 0 AND 1),
  confidence INTEGER CHECK (confidence IS NULL OR confidence BETWEEN 1 AND 5),
  delay_days REAL CHECK (delay_days IS NULL OR delay_days >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_evidence_concept ON learning_evidence(concept_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_evidence_time ON learning_evidence(occurred_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evidence_source ON learning_evidence(source_kind, source_id, concept_id)
  WHERE source_kind IN ('flashcard_review', 'exam_answer');

CREATE TABLE IF NOT EXISTS mistakes (
  id TEXT PRIMARY KEY NOT NULL,
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  problem TEXT NOT NULL CHECK (length(trim(problem)) > 0),
  attempt TEXT NOT NULL DEFAULT '',
  incorrect_step TEXT NOT NULL DEFAULT '',
  correct_reasoning TEXT NOT NULL DEFAULT '',
  suspected_cause TEXT NOT NULL DEFAULT '',
  error_type TEXT NOT NULL DEFAULT 'unclassified' CHECK (error_type IN (
    'notation', 'prerequisite', 'concept', 'strategy', 'algebra', 'arithmetic',
    'interpretation', 'identity', 'hint', 'retention', 'unclassified')),
  error_type_origin TEXT NOT NULL DEFAULT 'user' CHECK (error_type_origin IN ('user', 'ai', 'system')),
  status TEXT NOT NULL DEFAULT 'suspected' CHECK (status IN ('suspected', 'verified', 'rejected', 'resolved')),
  sources TEXT,
  source_kind TEXT,
  source_id TEXT,
  occurred_at INTEGER NOT NULL,
  next_review_at INTEGER,
  reassessments TEXT,
  resolved_at INTEGER,
  resolution_evidence_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mistakes_status ON mistakes(status, next_review_at);
CREATE INDEX IF NOT EXISTS idx_mistakes_course ON mistakes(course_id);
CREATE INDEX IF NOT EXISTS idx_mistakes_source ON mistakes(source_kind, source_id);

CREATE TABLE IF NOT EXISTS mistake_concepts (
  mistake_id TEXT NOT NULL REFERENCES mistakes(id) ON DELETE CASCADE,
  concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  PRIMARY KEY (mistake_id, concept_id)
);
CREATE INDEX IF NOT EXISTS idx_mistake_concepts_concept ON mistake_concepts(concept_id);

CREATE TABLE IF NOT EXISTS mastery_cache (
  concept_id TEXT PRIMARY KEY NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  level TEXT NOT NULL,
  p_known REAL,
  uncertainty REAL NOT NULL,
  evidence_count INTEGER NOT NULL,
  last_evidence_at INTEGER,
  reason TEXT NOT NULL,
  model_version INTEGER NOT NULL,
  computed_at INTEGER NOT NULL
);
`;
