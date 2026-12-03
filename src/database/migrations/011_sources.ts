/**
 * Sources for retrieval (RAG), the background job queue and the Ask Emerald
 * suggestion layer.
 *
 * - `sources` is one indexed item (a PDF or a notebook) with its provenance:
 *   where the text came from (`origin`), how far it can be trusted
 *   (`reliability`) and a hash of the indexed text, which is what invalidates
 *   chunks, embeddings and cached context packs when the item changes.
 *   `ref_id` points at documents.id or notebooks.id; it has no foreign key
 *   because it is polymorphic, so the indexer removes sources whose item is
 *   gone and retrieval skips items in the trash.
 * - `source_chunks` hold the searchable passages with the page they came
 *   from and their character range on that page, so every citation maps back
 *   to a real page. The FTS5 index over them is created at run time when the
 *   SQLite build has FTS5 (Android does; the web build does not and falls
 *   back to LIKE), so this migration runs everywhere. `seq` is the FTS rowid:
 *   an explicit integer, because implicit rowids may change on VACUUM.
 * - `chunk_embeddings` are optional vectors (Float32, little-endian) made by
 *   the user's AI server. A vector is only valid while `chunk_hash` equals the
 *   chunk's hash and only comparable with vectors of the same `model`.
 * - `page_transcripts` hold opt-in AI readings of handwritten pages, keyed by
 *   an ink signature so a changed page is read again.
 * - `context_packs` cache the assembled context of small, stable scopes
 *   (context caching); `retrieval_log` keeps per-request metrics.
 * - `jobs` is the persistent background queue: priority, dedupe key (unique
 *   among queued and running jobs), attempts with backoff, cancel, progress.
 * - `suggestions` are Ask Emerald and live-assistance answers. They are
 *   drawn in their own layer over the page and never written into the ink.
 */
export const migration011 = `
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('document', 'notebook')),
  ref_id TEXT NOT NULL,
  title TEXT NOT NULL,
  origin TEXT NOT NULL,
  reliability TEXT NOT NULL DEFAULT 'own' CHECK (reliability IN ('own', 'course', 'ai')),
  signature TEXT NOT NULL DEFAULT '',
  content_hash TEXT NOT NULL,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  char_count INTEGER NOT NULL DEFAULT 0,
  indexed_at INTEGER NOT NULL,
  changed_at INTEGER NOT NULL,
  UNIQUE (kind, ref_id)
);

CREATE TABLE IF NOT EXISTS source_chunks (
  id TEXT PRIMARY KEY NOT NULL,
  seq INTEGER NOT NULL,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  page_index INTEGER NOT NULL,
  page_id TEXT,
  heading TEXT,
  text TEXT NOT NULL,
  char_start INTEGER NOT NULL,
  char_end INTEGER NOT NULL,
  tokens INTEGER NOT NULL,
  origin TEXT NOT NULL,
  hash TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chunks_seq ON source_chunks(seq);
CREATE INDEX IF NOT EXISTS idx_chunks_source ON source_chunks(source_id, ordinal);
CREATE INDEX IF NOT EXISTS idx_chunks_page ON source_chunks(source_id, page_index);

CREATE TABLE IF NOT EXISTS chunk_embeddings (
  chunk_id TEXT PRIMARY KEY NOT NULL REFERENCES source_chunks(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  provider TEXT,
  dims INTEGER NOT NULL,
  vector BLOB NOT NULL,
  chunk_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_embeddings_model ON chunk_embeddings(model);

CREATE TABLE IF NOT EXISTS page_transcripts (
  page_id TEXT PRIMARY KEY NOT NULL REFERENCES notebook_pages(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  signature TEXT NOT NULL,
  confidence TEXT NOT NULL DEFAULT 'medium',
  model TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS context_packs (
  scope_key TEXT PRIMARY KEY NOT NULL,
  content_hash TEXT NOT NULL,
  text TEXT NOT NULL,
  refs TEXT NOT NULL,
  tokens INTEGER NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  used_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS retrieval_log (
  id TEXT PRIMARY KEY NOT NULL,
  at INTEGER NOT NULL,
  scope TEXT NOT NULL,
  strategy TEXT NOT NULL CHECK (strategy IN ('cache', 'full', 'rag', 'none')),
  cache_hit INTEGER NOT NULL DEFAULT 0,
  lexical_mode TEXT NOT NULL,
  semantic INTEGER NOT NULL DEFAULT 0,
  candidates INTEGER NOT NULL DEFAULT 0,
  chunks_used INTEGER NOT NULL DEFAULT 0,
  context_tokens INTEGER NOT NULL DEFAULT 0,
  elapsed_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_retrieval_at ON retrieval_log(at);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  dedupe_key TEXT,
  payload TEXT NOT NULL DEFAULT '{}',
  priority INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  run_after INTEGER NOT NULL,
  progress REAL NOT NULL DEFAULT 0,
  progress_label TEXT,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_dedupe_active ON jobs(dedupe_key)
  WHERE dedupe_key IS NOT NULL AND status IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS idx_jobs_pick ON jobs(status, priority, run_after);

CREATE TABLE IF NOT EXISTS suggestions (
  id TEXT PRIMARY KEY NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('ask', 'live')),
  scope TEXT NOT NULL CHECK (scope IN ('selection', 'page', 'notebook', 'folder', 'document')),
  action TEXT NOT NULL,
  question TEXT NOT NULL DEFAULT '',
  notebook_id TEXT REFERENCES notebooks(id) ON DELETE CASCADE,
  page_id TEXT REFERENCES notebook_pages(id) ON DELETE CASCADE,
  document_id TEXT REFERENCES documents(id) ON DELETE CASCADE,
  page_index INTEGER,
  folder_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
  x REAL,
  y REAL,
  width REAL,
  height REAL,
  body TEXT NOT NULL DEFAULT '',
  refs TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'streaming', 'complete', 'error', 'stopped')),
  strategy TEXT,
  model TEXT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  error TEXT,
  dismissed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_suggestions_notebook ON suggestions(notebook_id, created_at);
CREATE INDEX IF NOT EXISTS idx_suggestions_page ON suggestions(page_id);
CREATE INDEX IF NOT EXISTS idx_suggestions_document ON suggestions(document_id, page_index);
CREATE INDEX IF NOT EXISTS idx_suggestions_folder ON suggestions(folder_id);
`;
