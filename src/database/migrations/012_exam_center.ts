/**
 * Exam Command Center, syllabus import, assessment blueprints and drills.
 *
 * - `questions.assessment` names what a question asks the student to do
 *   (explain, derive, spot the error, ...), independent of its answer
 *   format (`type`). NULL for questions written before this migration.
 * - `practice_exams.blueprint` is a snapshot (JSON) of the blueprint an
 *   exam was built from, so editing or deleting the blueprint later does not
 *   change what the exam was meant to cover.
 * - `assessment_blueprints` are editable recipes for practice exams.
 * - `exam_plans` holds what the student knows about a real exam beyond its
 *   date: their own target, hours available, the actual requirements (from
 *   the syllabus or the professor) and the sources to study from.
 * - `exam_topics` is the exam's scope: which course topics it covers and how
 *   important each is (1 low .. 3 high). No rows means the whole course.
 * - `drill_attempts` are strategy recognition and mathematical literacy
 *   answers. They are the original record; evidence for the learner model is
 *   written alongside when a concept is linked.
 * - `syllabus_imports` records what was extracted and what the student
 *   confirmed, so a later import can be compared with the earlier one.
 *
 * Statements other than ALTER TABLE are idempotent.
 */
export const migration012 = `
ALTER TABLE questions ADD COLUMN assessment TEXT;
ALTER TABLE practice_exams ADD COLUMN blueprint TEXT;

CREATE TABLE IF NOT EXISTS assessment_blueprints (
  id TEXT PRIMARY KEY NOT NULL,
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT NOT NULL DEFAULT '',
  spec TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_blueprints_course ON assessment_blueprints(course_id);

CREATE TABLE IF NOT EXISTS exam_plans (
  exam_id TEXT PRIMARY KEY NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  target TEXT NOT NULL DEFAULT '',
  hours_per_week REAL CHECK (hours_per_week IS NULL OR (hours_per_week >= 0 AND hours_per_week <= 100)),
  requirements TEXT,
  sources TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS exam_topics (
  exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  importance INTEGER NOT NULL DEFAULT 2 CHECK (importance BETWEEN 1 AND 3),
  PRIMARY KEY (exam_id, topic_id)
);
CREATE INDEX IF NOT EXISTS idx_exam_topics_topic ON exam_topics(topic_id);

CREATE TABLE IF NOT EXISTS drill_attempts (
  id TEXT PRIMARY KEY NOT NULL,
  drill TEXT NOT NULL CHECK (drill IN ('strategy', 'literacy')),
  category TEXT NOT NULL,
  item_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  response TEXT NOT NULL DEFAULT '',
  expected TEXT NOT NULL DEFAULT '',
  outcome REAL NOT NULL CHECK (outcome BETWEEN 0 AND 1),
  justification TEXT NOT NULL DEFAULT '',
  justified INTEGER CHECK (justified IS NULL OR justified IN (0, 1)),
  confidence INTEGER CHECK (confidence IS NULL OR confidence BETWEEN 1 AND 5),
  duration_ms INTEGER,
  concept_id TEXT REFERENCES concepts(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_drills_kind ON drill_attempts(drill, category, created_at);
CREATE INDEX IF NOT EXISTS idx_drills_concept ON drill_attempts(concept_id);

CREATE TABLE IF NOT EXISTS syllabus_imports (
  id TEXT PRIMARY KEY NOT NULL,
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('document', 'text', 'manual')),
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  extracted TEXT NOT NULL,
  applied TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_syllabus_course ON syllabus_imports(course_id, created_at);
`;
