/**
 * Notes library: nested coloured folders, favourites, tags, a trash and
 * content hashes for PDF deduplication.
 *
 * Deletion rules:
 * - Nothing the user made is removed by a cascade they did not ask for.
 *   Deleting a notebook, PDF or folder only sets `deleted_at` (the trash).
 *   Trashing a folder trashes its subfolders and every item inside them with
 *   the same timestamp, so restoring the folder brings exactly that set back.
 * - Rows are removed only by an explicit permanent delete from the trash.
 *   Purging a folder removes its subfolders (parent_id ON DELETE CASCADE);
 *   any item still pointing at a removed folder falls back to the root
 *   (folder_id ON DELETE SET NULL), it is never deleted with the folder.
 * - Tag links cascade with their tag and their item: they are metadata only.
 */
export const migration005 = `
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY NOT NULL,
  parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_folders_parent ON folders(parent_id, position);
CREATE INDEX IF NOT EXISTS idx_folders_deleted ON folders(deleted_at);

ALTER TABLE notebooks ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL;
ALTER TABLE notebooks ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notebooks ADD COLUMN deleted_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_notebooks_folder ON notebooks(folder_id);
CREATE INDEX IF NOT EXISTS idx_notebooks_deleted ON notebooks(deleted_at);

ALTER TABLE documents ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL;
ALTER TABLE documents ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0;
ALTER TABLE documents ADD COLUMN deleted_at INTEGER;
ALTER TABLE documents ADD COLUMN content_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_documents_folder ON documents(folder_id);
CREATE INDEX IF NOT EXISTS idx_documents_deleted ON documents(deleted_at);
CREATE INDEX IF NOT EXISTS idx_documents_hash ON documents(content_hash);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  color TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS notebook_tags (
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (notebook_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_notebook_tags_tag ON notebook_tags(tag_id);

CREATE TABLE IF NOT EXISTS document_tags (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (document_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_document_tags_tag ON document_tags(tag_id);
`;
