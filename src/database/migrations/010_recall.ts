/**
 * Recall covers: regions of a notebook page hidden for active recall and
 * scheduled with the same FSRS model as flashcards. The ink underneath is
 * never changed; a cover is only a rectangle (and optional lasso outline)
 * in page units.
 */
export const migration010 = `
CREATE TABLE IF NOT EXISTS recall_covers (
  id TEXT PRIMARY KEY NOT NULL,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  page_id TEXT NOT NULL REFERENCES notebook_pages(id) ON DELETE CASCADE,
  x REAL NOT NULL,
  y REAL NOT NULL,
  width REAL NOT NULL CHECK (width > 0),
  height REAL NOT NULL CHECK (height > 0),
  outline TEXT,
  label TEXT NOT NULL DEFAULT '',
  srs TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  reviews INTEGER NOT NULL DEFAULT 0,
  last_grade INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_covers_page ON recall_covers(page_id);
CREATE INDEX IF NOT EXISTS idx_covers_due ON recall_covers(due_at);
`;
