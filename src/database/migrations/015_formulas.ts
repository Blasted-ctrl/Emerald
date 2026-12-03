/**
 * Formula and theorem library. One row per formula, theorem, law or
 * definition, written by the student or added from the starter set. Lists
 * (variables, sources, related ids) are JSON text; related formulas are kept
 * symmetric by the repository.
 */
export const migration015 = `
CREATE TABLE IF NOT EXISTS formulas (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL DEFAULT 'formula' CHECK (kind IN ('formula', 'theorem', 'law', 'definition')),
  name TEXT NOT NULL,
  expression TEXT NOT NULL DEFAULT '',
  purpose TEXT NOT NULL DEFAULT '',
  variables TEXT NOT NULL DEFAULT '[]',
  assumptions TEXT NOT NULL DEFAULT '',
  derivation TEXT NOT NULL DEFAULT '',
  example TEXT NOT NULL DEFAULT '',
  mistakes TEXT NOT NULL DEFAULT '',
  sources TEXT NOT NULL DEFAULT '[]',
  related TEXT NOT NULL DEFAULT '[]',
  domain TEXT NOT NULL DEFAULT '',
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  concept_id TEXT REFERENCES concepts(id) ON DELETE SET NULL,
  origin TEXT NOT NULL DEFAULT 'user' CHECK (origin IN ('user', 'starter')),
  starter_key TEXT,
  favourite INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_formulas_course ON formulas(course_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_formulas_starter ON formulas(starter_key) WHERE starter_key IS NOT NULL;
`;
