/**
 * Code Lab: saved snippets, optionally filed under a course and a concept.
 * `origin` records whether the student wrote the code or brought it in from
 * a message or note (for example a tutor answer). Imported code is shown
 * with a warning and, like all code, only runs when the student presses Run.
 * Language and origin are validated by the repository rather than a CHECK,
 * so adding a language later does not need a table rebuild.
 */
export const migration019 = `
CREATE TABLE IF NOT EXISTS code_snippets (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  language TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  concept_id TEXT REFERENCES concepts(id) ON DELETE SET NULL,
  origin TEXT NOT NULL DEFAULT 'user',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_code_snippets_updated ON code_snippets(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_code_snippets_course ON code_snippets(course_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_code_snippets_concept ON code_snippets(concept_id);
`;
