/**
 * PDF annotations get the same binary ink storage as notebook strokes, so one
 * editor can write to both. Documents cache their page sizes so opening a
 * large PDF does not need to re-measure every page.
 */
export const migration002 = `
ALTER TABLE pdf_annotations ADD COLUMN points BLOB;
ALTER TABLE pdf_annotations ADD COLUMN min_x REAL;
ALTER TABLE pdf_annotations ADD COLUMN min_y REAL;
ALTER TABLE pdf_annotations ADD COLUMN max_x REAL;
ALTER TABLE pdf_annotations ADD COLUMN max_y REAL;
ALTER TABLE pdf_annotations ADD COLUMN z INTEGER NOT NULL DEFAULT 0;

ALTER TABLE documents ADD COLUMN page_sizes TEXT;
ALTER TABLE documents ADD COLUMN text_status TEXT NOT NULL DEFAULT 'unknown';

CREATE TABLE IF NOT EXISTS document_page_text (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page_index INTEGER NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (document_id, page_index)
);
`;
