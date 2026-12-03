/**
 * Studio: generated study resources (guides, formula sheets, glossaries,
 * FAQs, mind maps, comparisons, audio lesson scripts, concept translations,
 * Build It projects, reverse engineering, What If and Concept DNA).
 *
 * - `content` is validated JSON in the shape the model produced; it is
 *   validated again whenever it is read.
 * - `inputs_hash` and `prompt_version` make up the cache key: the same
 *   kind, topic, settings, sources and concept with the same prompt version
 *   reuse the stored output instead of calling the AI again.
 * - `state` is the learner's own progress (audio position and bookmarks,
 *   project milestones, predictions), kept apart from the generated content.
 * - `previous_content` keeps the version replaced by the last regeneration,
 *   so a regeneration can be undone once.
 * - studio_questions holds questions asked while an audio lesson was paused.
 */
export const migration013 = `
CREATE TABLE IF NOT EXISTS studio_artifacts (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  concept_id TEXT REFERENCES concepts(id) ON DELETE SET NULL,
  topic TEXT NOT NULL DEFAULT '',
  settings TEXT NOT NULL,
  sources TEXT NOT NULL DEFAULT '[]',
  inputs_hash TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  content TEXT NOT NULL,
  warnings TEXT NOT NULL DEFAULT '[]',
  model TEXT,
  state TEXT NOT NULL DEFAULT '{}',
  previous_content TEXT,
  generated_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_studio_updated ON studio_artifacts(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_studio_cache ON studio_artifacts(kind, inputs_hash);
CREATE INDEX IF NOT EXISTS idx_studio_course ON studio_artifacts(course_id);

CREATE TABLE IF NOT EXISTS studio_questions (
  id TEXT PRIMARY KEY NOT NULL,
  artifact_id TEXT NOT NULL REFERENCES studio_artifacts(id) ON DELETE CASCADE,
  chapter INTEGER NOT NULL,
  segment INTEGER NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'complete',
  model TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_studio_questions ON studio_questions(artifact_id, chapter, segment);
`;
