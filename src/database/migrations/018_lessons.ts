/**
 * Interactive lessons and blocks embedded on notebook pages.
 *
 * - `lessons.content` holds the validated lesson JSON (schema version in
 *   `schema_version`, see src/features/lessons/schema.ts). Title, course and
 *   concept sit in columns so lists and evidence never parse the JSON.
 * - `lesson_progress` keeps one row per lesson: where the student is, what
 *   they did with each block (`state`, JSON keyed by block id) and the run
 *   number, which grows on every restart so each run's answers are their own
 *   evidence.
 * - `page_embeds` are cards placed on a notebook page that open a lesson, a
 *   Lab experiment (saved, or a catalogue entry), a formula or a flashcard
 *   deck. They sit over the page like link badges and never touch the ink.
 *   Deleting the page removes them; deleting what they point at does too
 *   (the triggers), except catalogue entries, which are built in.
 *
 * Every statement is idempotent so the migration is safe to re-run if
 * version numbers are renumbered when branches merge.
 */
export const migration018 = `
CREATE TABLE IF NOT EXISTS lessons (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  summary TEXT NOT NULL DEFAULT '',
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  concept_id TEXT REFERENCES concepts(id) ON DELETE SET NULL,
  schema_version INTEGER NOT NULL,
  content TEXT NOT NULL,
  block_count INTEGER NOT NULL DEFAULT 0 CHECK (block_count >= 0),
  origin TEXT NOT NULL DEFAULT 'user' CHECK (origin IN ('user', 'ai')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lessons_updated ON lessons(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_lessons_course ON lessons(course_id);

CREATE TABLE IF NOT EXISTS lesson_progress (
  lesson_id TEXT PRIMARY KEY NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  run INTEGER NOT NULL DEFAULT 1 CHECK (run >= 1),
  current_index INTEGER NOT NULL DEFAULT 0 CHECK (current_index >= 0),
  state TEXT NOT NULL DEFAULT '{}',
  started_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER
);

CREATE TABLE IF NOT EXISTS page_embeds (
  id TEXT PRIMARY KEY NOT NULL,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  page_id TEXT NOT NULL REFERENCES notebook_pages(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('lesson', 'lab_experiment', 'lab_entry', 'formula', 'flashcard_deck')),
  target_id TEXT NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  width REAL NOT NULL CHECK (width > 0),
  height REAL NOT NULL CHECK (height > 0),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_page_embeds_page ON page_embeds(notebook_id, page_id);
CREATE INDEX IF NOT EXISTS idx_page_embeds_target ON page_embeds(kind, target_id);

CREATE TRIGGER IF NOT EXISTS trg_embeds_lesson_deleted AFTER DELETE ON lessons BEGIN
  DELETE FROM page_embeds WHERE kind = 'lesson' AND target_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_embeds_lab_deleted AFTER DELETE ON lab_experiments BEGIN
  DELETE FROM page_embeds WHERE kind = 'lab_experiment' AND target_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_embeds_formula_deleted AFTER DELETE ON formulas BEGIN
  DELETE FROM page_embeds WHERE kind = 'formula' AND target_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_embeds_deck_deleted AFTER DELETE ON flashcard_decks BEGIN
  DELETE FROM page_embeds WHERE kind = 'flashcard_deck' AND target_id = OLD.id;
END;
`;
