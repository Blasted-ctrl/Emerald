/**
 * Notes extras: images placed on notebook pages, links between notes (with
 * backlinks), page bookmarks (the notebook outline) and recently closed notes
 * (which also remember the page to reopen at).
 *
 * - `page_images.file_path` is relative to the app's document directory
 *   ("notebook-images/<id>.jpg") so backups find and carry the file.
 * - `note_links` go from a region of a notebook page (or a whole page) to a
 *   notebook, a page, a document or a web address. Deleting either end
 *   removes the link (page sources cascade; the triggers cover the rest).
 * - `closed_notes` keeps one row per note: the newest rows are the
 *   "recently closed" list and `page` is where the note reopens.
 *
 * Every statement is idempotent so the migration is safe to re-run if
 * version numbers are renumbered when branches merge.
 */
export const migration014 = `
CREATE TABLE IF NOT EXISTS page_images (
  id TEXT PRIMARY KEY NOT NULL,
  page_id TEXT NOT NULL REFERENCES notebook_pages(id) ON DELETE CASCADE,
  file_path TEXT NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  width REAL NOT NULL CHECK (width > 0),
  height REAL NOT NULL CHECK (height > 0),
  rotation REAL NOT NULL DEFAULT 0,
  z INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_page_images_page ON page_images(page_id, z);
CREATE INDEX IF NOT EXISTS idx_page_images_file ON page_images(file_path);

CREATE TABLE IF NOT EXISTS note_links (
  id TEXT PRIMARY KEY NOT NULL,
  source_notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  source_page_id TEXT NOT NULL REFERENCES notebook_pages(id) ON DELETE CASCADE,
  x REAL,
  y REAL,
  width REAL,
  height REAL,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('notebook', 'page', 'document', 'url')),
  target_id TEXT,
  target_page_index INTEGER,
  url TEXT,
  label TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  CHECK ((target_kind = 'url' AND url IS NOT NULL AND target_id IS NULL) OR (target_kind != 'url' AND target_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_links_source ON note_links(source_notebook_id, source_page_id);
CREATE INDEX IF NOT EXISTS idx_links_target ON note_links(target_kind, target_id);

CREATE TRIGGER IF NOT EXISTS trg_links_notebook_deleted AFTER DELETE ON notebooks BEGIN
  DELETE FROM note_links WHERE target_kind = 'notebook' AND target_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_links_page_deleted AFTER DELETE ON notebook_pages BEGIN
  DELETE FROM note_links WHERE target_kind = 'page' AND target_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_links_document_deleted AFTER DELETE ON documents BEGIN
  DELETE FROM note_links WHERE target_kind = 'document' AND target_id = OLD.id;
END;

CREATE TABLE IF NOT EXISTS page_bookmarks (
  page_id TEXT PRIMARY KEY NOT NULL REFERENCES notebook_pages(id) ON DELETE CASCADE,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bookmarks_notebook ON page_bookmarks(notebook_id);

CREATE TABLE IF NOT EXISTS closed_notes (
  notebook_id TEXT PRIMARY KEY NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  page INTEGER NOT NULL DEFAULT 0 CHECK (page >= 0),
  closed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_closed_notes_time ON closed_notes(closed_at);
`;
