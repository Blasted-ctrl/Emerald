import type { Chunk } from '@/features/sources/chunking';
import type { Reliability, SourceKind } from '@/features/sources/citations';
import { bm25Scores, ftsQuery } from '@/features/sources/lexical';
import type { Strategy } from '@/features/sources/policy';
import type { Candidate } from '@/features/sources/ranking';
import { cosine, decodeVector, encodeVector } from '@/features/sources/vectors';
import { toLikePattern } from '@/database/repositories/search';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

/**
 * Indexed sources, their chunks, the full-text index, embeddings, page
 * transcripts, cached context packs and retrieval metrics.
 */

export type LexicalMode = 'fts5' | 'like';

export type SourceRow = {
  id: ID;
  kind: SourceKind;
  refId: ID;
  title: string;
  origin: string;
  reliability: Reliability;
  signature: string;
  contentHash: string;
  chunkCount: number;
  charCount: number;
  indexedAt: number;
  changedAt: number;
};

type RawSource = {
  id: string;
  kind: SourceKind;
  ref_id: string;
  title: string;
  origin: string;
  reliability: Reliability;
  signature: string;
  content_hash: string;
  chunk_count: number;
  char_count: number;
  indexed_at: number;
  changed_at: number;
};

const mapSource = (r: RawSource): SourceRow => ({
  id: r.id,
  kind: r.kind,
  refId: r.ref_id,
  title: r.title,
  origin: r.origin,
  reliability: r.reliability,
  signature: r.signature,
  contentHash: r.content_hash,
  chunkCount: r.chunk_count,
  charCount: r.char_count,
  indexedAt: r.indexed_at,
  changedAt: r.changed_at,
});

/** What retrieval may search: either everything, or these items and folders. */
export type ScopeSpec =
  | { kind: 'all' }
  | { kind: 'notebook'; id: ID }
  | { kind: 'document'; id: ID }
  | { kind: 'folder'; id: ID }
  | { kind: 'course'; id: ID };

export type IndexInput = {
  kind: SourceKind;
  refId: ID;
  title: string;
  origin: string;
  reliability: Reliability;
  signature: string;
  contentHash: string;
  chunks: readonly Chunk[];
};

// ---- Full-text index ---------------------------------------------------------

const ftsReady = new WeakMap<SqlDatabase, Promise<LexicalMode>>();

/**
 * Creates the FTS5 index and its sync triggers if this SQLite build has FTS5,
 * and fills it for chunks written before it existed. Resolves to the mode
 * retrieval must use. Probed once per connection.
 */
export function lexicalMode(db: SqlDatabase): Promise<LexicalMode> {
  let ready = ftsReady.get(db);
  if (!ready) {
    ready = setUpFts(db);
    ftsReady.set(db, ready);
  }
  return ready;
}

async function setUpFts(db: SqlDatabase): Promise<LexicalMode> {
  try {
    await db.execAsync(
      `CREATE VIRTUAL TABLE IF NOT EXISTS source_chunks_fts USING fts5(heading, text, tokenize = 'unicode61 remove_diacritics 2');`,
    );
    await db.execAsync(`
      CREATE TRIGGER IF NOT EXISTS source_chunks_fts_ai AFTER INSERT ON source_chunks BEGIN
        INSERT INTO source_chunks_fts (rowid, heading, text) VALUES (new.seq, COALESCE(new.heading, ''), new.text);
      END;
      CREATE TRIGGER IF NOT EXISTS source_chunks_fts_ad AFTER DELETE ON source_chunks BEGIN
        DELETE FROM source_chunks_fts WHERE rowid = old.seq;
      END;`);
    const counts = await db.getFirstAsync<{ chunks: number; fts: number }>(
      'SELECT (SELECT COUNT(*) FROM source_chunks) AS chunks, (SELECT COUNT(*) FROM source_chunks_fts) AS fts',
    );
    if (counts && counts.chunks !== counts.fts) {
      await db.execAsync(
        `DELETE FROM source_chunks_fts;
         INSERT INTO source_chunks_fts (rowid, heading, text) SELECT seq, COALESCE(heading, ''), text FROM source_chunks;`,
      );
    }
    return 'fts5';
  } catch {
    // No FTS5 in this build (the web preview). Triggers left over from a
    // restored backup would make every chunk write fail, so drop them.
    await db
      .execAsync('DROP TRIGGER IF EXISTS source_chunks_fts_ai; DROP TRIGGER IF EXISTS source_chunks_fts_ad;')
      .catch(() => undefined);
    return 'like';
  }
}

// ---- Candidate rows ----------------------------------------------------------

type CandidateRow = {
  id: string;
  source_id: string;
  kind: SourceKind;
  ref_id: string;
  title: string;
  page_index: number;
  page_id: string | null;
  heading: string | null;
  text: string;
  tokens: number;
  char_start: number;
  char_end: number;
  origin: string;
  reliability: Reliability;
};

const CANDIDATE_COLUMNS = `c.id, c.source_id, s.kind, s.ref_id, s.title, c.page_index, c.page_id, c.heading, c.text,
  c.tokens, c.char_start, c.char_end, c.origin, CASE WHEN c.origin = 'ai-transcript' THEN 'ai' ELSE s.reliability END AS reliability`;

const toCandidate = (r: CandidateRow): Candidate => ({
  id: r.id,
  sourceId: r.source_id,
  kind: r.kind,
  refId: r.ref_id,
  title: r.title,
  pageIndex: r.page_index,
  pageId: r.page_id,
  heading: r.heading,
  text: r.text,
  tokens: r.tokens,
  charStart: r.char_start,
  charEnd: r.char_end,
  origin: r.origin,
  reliability: r.reliability,
});

const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/** Items in the trash or archived are never searched. */
const LIVE_ITEM = `(
  (s.kind = 'notebook' AND EXISTS (SELECT 1 FROM notebooks n WHERE n.id = s.ref_id AND n.deleted_at IS NULL))
  OR (s.kind = 'document' AND EXISTS (SELECT 1 FROM documents d WHERE d.id = s.ref_id AND d.deleted_at IS NULL))
)`;

export const sourcesRepo = {
  lexicalMode,

  async get(db: SqlDatabase, kind: SourceKind, refId: ID): Promise<SourceRow | null> {
    const r = await db.getFirstAsync<RawSource>('SELECT * FROM sources WHERE kind = ? AND ref_id = ?', [kind, refId]);
    return r ? mapSource(r) : null;
  },

  async byId(db: SqlDatabase, id: ID): Promise<SourceRow | null> {
    const r = await db.getFirstAsync<RawSource>('SELECT * FROM sources WHERE id = ?', [id]);
    return r ? mapSource(r) : null;
  },

  async list(db: SqlDatabase): Promise<SourceRow[]> {
    return (await db.getAllAsync<RawSource>('SELECT * FROM sources ORDER BY title')).map(mapSource);
  },

  /**
   * Stores a source's chunks. Unchanged content (same hash) only refreshes
   * the title and signature. Changed content replaces the chunks, but keeps
   * the embedding of every chunk whose text is identical, so a small edit
   * does not re-embed a whole document.
   */
  async saveIndex(db: SqlDatabase, input: IndexInput, now = Date.now()): Promise<{ id: ID; status: 'created' | 'updated' | 'unchanged' }> {
    await lexicalMode(db);
    let result: { id: ID; status: 'created' | 'updated' | 'unchanged' } = { id: '', status: 'unchanged' };
    await db.transaction(async () => {
      const existing = await db.getFirstAsync<RawSource>('SELECT * FROM sources WHERE kind = ? AND ref_id = ?', [input.kind, input.refId]);
      if (existing && existing.content_hash === input.contentHash) {
        await db.runAsync('UPDATE sources SET title = ?, signature = ?, origin = ?, reliability = ?, indexed_at = ? WHERE id = ?', [
          input.title,
          input.signature,
          input.origin,
          input.reliability,
          now,
          existing.id,
        ]);
        result = { id: existing.id, status: 'unchanged' };
        return;
      }
      const id = existing?.id ?? createId(now);
      type Kept = { model: string; provider: string | null; dims: number; vector: Uint8Array; chunk_hash: string };
      const kept = new Map<string, Kept>();
      if (existing) {
        const rows = await db.getAllAsync<Kept>(
          `SELECT e.model, e.provider, e.dims, e.vector, e.chunk_hash FROM chunk_embeddings e
           JOIN source_chunks c ON c.id = e.chunk_id WHERE c.source_id = ? AND e.chunk_hash = c.hash`,
          [id],
        );
        for (const r of rows) kept.set(r.chunk_hash, r);
        await db.runAsync('DELETE FROM source_chunks WHERE source_id = ?', [id]);
      }
      const chars = input.chunks.reduce((s, c) => s + c.text.length, 0);
      if (existing) {
        await db.runAsync(
          `UPDATE sources SET title = ?, origin = ?, reliability = ?, signature = ?, content_hash = ?, chunk_count = ?, char_count = ?,
             indexed_at = ?, changed_at = ? WHERE id = ?`,
          [input.title, input.origin, input.reliability, input.signature, input.contentHash, input.chunks.length, chars, now, now, id],
        );
      } else {
        await db.runAsync(
          `INSERT INTO sources (id, kind, ref_id, title, origin, reliability, signature, content_hash, chunk_count, char_count, indexed_at, changed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, input.kind, input.refId, input.title, input.origin, input.reliability, input.signature, input.contentHash, input.chunks.length, chars, now, now],
        );
      }
      const maxSeq = await db.getFirstAsync<{ m: number | null }>('SELECT MAX(seq) AS m FROM source_chunks');
      let seq = (maxSeq?.m ?? 0) + 1;
      for (const c of input.chunks) {
        const chunkId = `${id}:${c.ordinal}`;
        await db.runAsync(
          `INSERT INTO source_chunks (id, seq, source_id, ordinal, page_index, page_id, heading, text, char_start, char_end, tokens, origin, hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [chunkId, seq++, id, c.ordinal, c.pageIndex, c.pageId, c.heading, c.text, c.charStart, c.charEnd, c.tokens, c.origin, c.hash],
        );
        const k = kept.get(c.hash);
        if (k) {
          await db.runAsync(
            'INSERT OR REPLACE INTO chunk_embeddings (chunk_id, model, provider, dims, vector, chunk_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [chunkId, k.model, k.provider, k.dims, k.vector, c.hash, now],
          );
        }
      }
      result = { id, status: existing ? 'updated' : 'created' };
    });
    return result;
  },

  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await lexicalMode(db);
    await db.transaction(async () => {
      await db.runAsync('DELETE FROM source_chunks WHERE source_id = ?', [id]);
      await db.runAsync('DELETE FROM sources WHERE id = ?', [id]);
    });
  },

  /** Ids of the sources a scope covers (never items in the trash). */
  async idsFor(db: SqlDatabase, scope: ScopeSpec): Promise<ID[]> {
    let rows: { id: string }[];
    switch (scope.kind) {
      case 'all':
        rows = await db.getAllAsync(`SELECT s.id FROM sources s WHERE ${LIVE_ITEM}`);
        break;
      case 'notebook':
      case 'document':
        rows = await db.getAllAsync(`SELECT s.id FROM sources s WHERE s.kind = ? AND s.ref_id = ? AND ${LIVE_ITEM}`, [scope.kind, scope.id]);
        break;
      case 'folder':
        rows = await db.getAllAsync(
          `WITH RECURSIVE sub(id) AS (
             SELECT id FROM folders WHERE id = ?1 AND deleted_at IS NULL
             UNION ALL SELECT f.id FROM folders f JOIN sub ON f.parent_id = sub.id WHERE f.deleted_at IS NULL
           )
           SELECT s.id FROM sources s
           WHERE (s.kind = 'notebook' AND EXISTS (SELECT 1 FROM notebooks n WHERE n.id = s.ref_id AND n.deleted_at IS NULL AND n.folder_id IN (SELECT id FROM sub)))
              OR (s.kind = 'document' AND EXISTS (SELECT 1 FROM documents d WHERE d.id = s.ref_id AND d.deleted_at IS NULL AND d.folder_id IN (SELECT id FROM sub)))`,
          [scope.id],
        );
        break;
      case 'course':
        rows = await db.getAllAsync(
          `SELECT s.id FROM sources s
           WHERE (s.kind = 'notebook' AND EXISTS (SELECT 1 FROM notebooks n WHERE n.id = s.ref_id AND n.deleted_at IS NULL AND n.course_id = ?1))
              OR (s.kind = 'document' AND EXISTS (SELECT 1 FROM documents d WHERE d.id = s.ref_id AND d.deleted_at IS NULL AND d.course_id = ?1))`,
          [scope.id],
        );
        break;
    }
    return rows.map((r) => r.id);
  },

  /** Size of a set of sources, for the cache-versus-retrieval decision. */
  async sizeOf(db: SqlDatabase, ids: readonly ID[]): Promise<{ totalTokens: number; sourceCount: number; lastChangedAt: number; chunkCount: number; sources: { id: ID; contentHash: string }[] }> {
    if (!ids.length) return { totalTokens: 0, sourceCount: 0, lastChangedAt: 0, chunkCount: 0, sources: [] };
    const rows = await db.getAllAsync<{ id: string; content_hash: string; changed_at: number; tokens: number | null; chunks: number }>(
      `SELECT s.id, s.content_hash, s.changed_at,
              (SELECT SUM(tokens) FROM source_chunks c WHERE c.source_id = s.id) AS tokens,
              (SELECT COUNT(*) FROM source_chunks c WHERE c.source_id = s.id) AS chunks
       FROM sources s WHERE s.id IN (${placeholders(ids.length)})`,
      ids,
    );
    return {
      totalTokens: rows.reduce((s, r) => s + (r.tokens ?? 0), 0),
      sourceCount: rows.filter((r) => r.chunks > 0).length,
      chunkCount: rows.reduce((s, r) => s + r.chunks, 0),
      lastChangedAt: rows.reduce((m, r) => Math.max(m, r.changed_at), 0),
      sources: rows.map((r) => ({ id: r.id, contentHash: r.content_hash })),
    };
  },

  /** Every chunk of these sources in reading order (for packs sent whole). */
  async chunksOf(db: SqlDatabase, ids: readonly ID[]): Promise<Candidate[]> {
    if (!ids.length) return [];
    const rows = await db.getAllAsync<CandidateRow>(
      `SELECT ${CANDIDATE_COLUMNS} FROM source_chunks c JOIN sources s ON s.id = c.source_id
       WHERE c.source_id IN (${placeholders(ids.length)}) ORDER BY s.title, s.id, c.ordinal`,
      ids,
    );
    return rows.map(toCandidate);
  },

  /** The first chunks of each source: an overview when a query has no usable words. */
  async leadingChunks(db: SqlDatabase, ids: readonly ID[], perSource = 2): Promise<Candidate[]> {
    if (!ids.length) return [];
    const rows = await db.getAllAsync<CandidateRow>(
      `SELECT ${CANDIDATE_COLUMNS} FROM source_chunks c JOIN sources s ON s.id = c.source_id
       WHERE c.source_id IN (${placeholders(ids.length)}) AND c.ordinal < ? ORDER BY s.changed_at DESC, c.ordinal`,
      [...ids, perSource],
    );
    return rows.map(toCandidate);
  },

  /** Chunks on given pages of one source (the page a question is about). */
  async chunksOnPage(db: SqlDatabase, sourceId: ID, pageIndex: number): Promise<Candidate[]> {
    const rows = await db.getAllAsync<CandidateRow>(
      `SELECT ${CANDIDATE_COLUMNS} FROM source_chunks c JOIN sources s ON s.id = c.source_id
       WHERE c.source_id = ? AND c.page_index = ? ORDER BY c.ordinal`,
      [sourceId, pageIndex],
    );
    return rows.map(toCandidate);
  },

  /**
   * Keyword search within sources. FTS5 with bm25 where available; otherwise
   * LIKE to find candidates and BM25 computed here. Scores: higher is better.
   */
  async lexicalSearch(db: SqlDatabase, ids: readonly ID[], terms: readonly string[], limit = 40): Promise<{ mode: LexicalMode; hits: Candidate[] }> {
    const mode = await sourcesRepo.lexicalMode(db);
    if (!ids.length || !terms.length) return { mode, hits: [] };
    if (mode === 'fts5') {
      const rows = await db.getAllAsync<CandidateRow & { rank: number }>(
        `SELECT ${CANDIDATE_COLUMNS}, bm25(source_chunks_fts, 2.0, 1.0) AS rank
         FROM source_chunks_fts f JOIN source_chunks c ON c.seq = f.rowid JOIN sources s ON s.id = c.source_id
         WHERE source_chunks_fts MATCH ? AND c.source_id IN (${placeholders(ids.length)})
         ORDER BY rank LIMIT ?`,
        [ftsQuery(terms), ...ids, limit],
      );
      return { mode, hits: rows.map((r) => ({ ...toCandidate(r), lexical: -r.rank })) };
    }
    const likes = terms.map((t) => toLikePattern(t));
    const conditions = likes.map(() => `c.text LIKE ? ESCAPE '\\' OR c.heading LIKE ? ESCAPE '\\'`).join(' OR ');
    const rows = await db.getAllAsync<CandidateRow>(
      `SELECT ${CANDIDATE_COLUMNS} FROM source_chunks c JOIN sources s ON s.id = c.source_id
       WHERE c.source_id IN (${placeholders(ids.length)}) AND (${conditions}) LIMIT 400`,
      [...ids, ...likes.flatMap((p) => [p, p])],
    );
    const total = await db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM source_chunks WHERE source_id IN (${placeholders(ids.length)})`,
      ids,
    );
    const scores = bm25Scores(
      rows.map((r) => ({ id: r.id, text: r.text, heading: r.heading })),
      terms,
      total?.n ?? rows.length,
    );
    const hits = rows
      .filter((r) => scores.has(r.id))
      .map((r) => ({ ...toCandidate(r), lexical: scores.get(r.id)! }))
      .sort((a, b) => b.lexical - a.lexical)
      .slice(0, limit);
    return { mode, hits };
  },

  // ---- Embeddings ------------------------------------------------------------

  /** Sources with at least one chunk that has no current vector (new or changed text). */
  async sourcesNeedingEmbedding(db: SqlDatabase, limit = 50): Promise<ID[]> {
    const rows = await db.getAllAsync<{ source_id: string }>(
      `SELECT DISTINCT c.source_id FROM source_chunks c LEFT JOIN chunk_embeddings e ON e.chunk_id = c.id
       WHERE e.chunk_id IS NULL OR e.chunk_hash <> c.hash LIMIT ?`,
      [limit],
    );
    return rows.map((r) => r.source_id);
  },

  /** Chunks of a source without a current vector from `model` (any vector counts when model is null). */
  async chunksNeedingEmbedding(db: SqlDatabase, sourceId: ID, model: string | null, limit = 64): Promise<{ id: ID; text: string; hash: string; heading: string | null }[]> {
    return db.getAllAsync(
      `SELECT c.id, c.text, c.hash, c.heading FROM source_chunks c
       LEFT JOIN chunk_embeddings e ON e.chunk_id = c.id
       WHERE c.source_id = ? AND (e.chunk_id IS NULL OR e.chunk_hash <> c.hash OR (? IS NOT NULL AND e.model <> ?))
       ORDER BY c.ordinal LIMIT ?`,
      [sourceId, model, model, limit],
    );
  },

  async saveEmbeddings(
    db: SqlDatabase,
    rows: readonly { chunkId: ID; chunkHash: string; vector: readonly number[] }[],
    meta: { model: string; provider: string | null },
    now = Date.now(),
  ): Promise<void> {
    if (!rows.length) return;
    await db.transaction(async () => {
      for (const r of rows) {
        await db.runAsync(
          `INSERT INTO chunk_embeddings (chunk_id, model, provider, dims, vector, chunk_hash, created_at)
           SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM source_chunks WHERE id = ? AND hash = ?)
           ON CONFLICT(chunk_id) DO UPDATE SET model = excluded.model, provider = excluded.provider, dims = excluded.dims,
             vector = excluded.vector, chunk_hash = excluded.chunk_hash, created_at = excluded.created_at`,
          [r.chunkId, meta.model, meta.provider, r.vector.length, encodeVector(r.vector), r.chunkHash, now, r.chunkId, r.chunkHash],
        );
      }
    });
  },

  /** The embedding model (and its provider) used for most vectors in these sources, if any. */
  async embeddingModelFor(db: SqlDatabase, ids: readonly ID[]): Promise<{ model: string; provider: string | null } | null> {
    if (!ids.length) return null;
    const r = await db.getFirstAsync<{ model: string; provider: string | null }>(
      `SELECT e.model, e.provider FROM chunk_embeddings e JOIN source_chunks c ON c.id = e.chunk_id
       WHERE c.source_id IN (${placeholders(ids.length)}) AND e.chunk_hash = c.hash
       GROUP BY e.model, e.provider ORDER BY COUNT(*) DESC LIMIT 1`,
      ids,
    );
    return r ?? null;
  },

  /**
   * Nearest chunks to a query vector among current vectors of `model`.
   * Vectors are read in pages so memory stays bounded on large libraries.
   */
  async semanticSearch(db: SqlDatabase, ids: readonly ID[], query: readonly number[], model: string, limit = 30, minScore = 0.2): Promise<Candidate[]> {
    if (!ids.length || !query.length) return [];
    const best: { id: string; score: number }[] = [];
    const page = 400;
    for (let offset = 0; ; offset += page) {
      const rows = await db.getAllAsync<{ id: string; vector: Uint8Array }>(
        `SELECT c.id, e.vector FROM chunk_embeddings e JOIN source_chunks c ON c.id = e.chunk_id
         WHERE c.source_id IN (${placeholders(ids.length)}) AND e.model = ? AND e.chunk_hash = c.hash AND e.dims = ?
         ORDER BY c.seq LIMIT ? OFFSET ?`,
        [...ids, model, query.length, page, offset],
      );
      for (const r of rows) {
        const score = cosine(query, decodeVector(r.vector));
        if (score < minScore) continue;
        best.push({ id: r.id, score });
      }
      best.sort((a, b) => b.score - a.score);
      best.length = Math.min(best.length, limit);
      if (rows.length < page) break;
    }
    if (!best.length) return [];
    const rows = await db.getAllAsync<CandidateRow>(
      `SELECT ${CANDIDATE_COLUMNS} FROM source_chunks c JOIN sources s ON s.id = c.source_id WHERE c.id IN (${placeholders(best.length)})`,
      best.map((b) => b.id),
    );
    const score = new Map(best.map((b) => [b.id, b.score]));
    return rows.map((r) => ({ ...toCandidate(r), semantic: score.get(r.id)! })).sort((a, b) => b.semantic! - a.semantic!);
  },

  // ---- Page transcripts (opt-in AI reading of handwriting) -------------------

  async transcripts(db: SqlDatabase, pageIds: readonly ID[]): Promise<Map<ID, { text: string; signature: string; confidence: string }>> {
    if (!pageIds.length) return new Map();
    const rows = await db.getAllAsync<{ page_id: string; text: string; signature: string; confidence: string }>(
      `SELECT page_id, text, signature, confidence FROM page_transcripts WHERE page_id IN (${placeholders(pageIds.length)})`,
      pageIds,
    );
    return new Map(rows.map((r) => [r.page_id, { text: r.text, signature: r.signature, confidence: r.confidence }]));
  },

  async saveTranscript(db: SqlDatabase, pageId: ID, t: { text: string; signature: string; confidence: string; model: string | null }, now = Date.now()) {
    await db.runAsync(
      `INSERT INTO page_transcripts (page_id, text, signature, confidence, model, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(page_id) DO UPDATE SET text = excluded.text, signature = excluded.signature, confidence = excluded.confidence,
         model = excluded.model, created_at = excluded.created_at`,
      [pageId, t.text, t.signature, t.confidence, t.model, now],
    );
  },

  // ---- Context packs (context caching) ---------------------------------------

  async getPack(db: SqlDatabase, scopeKey: string): Promise<{ contentHash: string; text: string; refs: string; tokens: number } | null> {
    const r = await db.getFirstAsync<{ content_hash: string; text: string; refs: string; tokens: number }>(
      'SELECT content_hash, text, refs, tokens FROM context_packs WHERE scope_key = ?',
      [scopeKey],
    );
    return r ? { contentHash: r.content_hash, text: r.text, refs: r.refs, tokens: r.tokens } : null;
  },

  async touchPack(db: SqlDatabase, scopeKey: string, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE context_packs SET hits = hits + 1, used_at = ? WHERE scope_key = ?', [now, scopeKey]);
  },

  async putPack(db: SqlDatabase, scopeKey: string, pack: { contentHash: string; text: string; refs: string; tokens: number }, now = Date.now()) {
    await db.runAsync(
      `INSERT INTO context_packs (scope_key, content_hash, text, refs, tokens, hits, created_at, used_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)
       ON CONFLICT(scope_key) DO UPDATE SET content_hash = excluded.content_hash, text = excluded.text, refs = excluded.refs,
         tokens = excluded.tokens, hits = 0, created_at = excluded.created_at, used_at = excluded.used_at`,
      [scopeKey, pack.contentHash, pack.text, pack.refs, pack.tokens, now, now],
    );
  },

  async dropPack(db: SqlDatabase, scopeKey: string): Promise<void> {
    await db.runAsync('DELETE FROM context_packs WHERE scope_key = ?', [scopeKey]);
  },

  async prunePacks(db: SqlDatabase, olderThan: number): Promise<number> {
    return (await db.runAsync('DELETE FROM context_packs WHERE used_at < ?', [olderThan])).changes;
  },

  // ---- Metrics -----------------------------------------------------------------

  async logRetrieval(
    db: SqlDatabase,
    entry: { scope: string; strategy: Strategy; cacheHit: boolean; lexicalMode: LexicalMode; semantic: boolean; candidates: number; chunksUsed: number; contextTokens: number; elapsedMs: number },
    now = Date.now(),
  ): Promise<void> {
    await db.runAsync(
      `INSERT INTO retrieval_log (id, at, scope, strategy, cache_hit, lexical_mode, semantic, candidates, chunks_used, context_tokens, elapsed_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        createId(now),
        now,
        entry.scope,
        entry.strategy,
        entry.cacheHit ? 1 : 0,
        entry.lexicalMode,
        entry.semantic ? 1 : 0,
        entry.candidates,
        entry.chunksUsed,
        entry.contextTokens,
        Math.round(entry.elapsedMs),
      ],
    );
  },

  async metrics(db: SqlDatabase, since: number): Promise<RetrievalMetrics> {
    const r = await db.getFirstAsync<{
      requests: number;
      cache: number | null;
      hits: number | null;
      full: number | null;
      rag: number | null;
      semantic: number | null;
      tokens: number | null;
      ms: number | null;
    }>(
      `SELECT COUNT(*) AS requests,
              SUM(strategy = 'cache') AS cache, SUM(cache_hit) AS hits, SUM(strategy = 'full') AS full, SUM(strategy = 'rag') AS rag,
              SUM(semantic) AS semantic, AVG(context_tokens) AS tokens, AVG(elapsed_ms) AS ms
       FROM retrieval_log WHERE at >= ?`,
      [since],
    );
    const idx = await db.getFirstAsync<{ sources: number; chunks: number; embedded: number; transcripts: number; packs: number }>(
      `SELECT (SELECT COUNT(*) FROM sources) AS sources, (SELECT COUNT(*) FROM source_chunks) AS chunks,
              (SELECT COUNT(*) FROM chunk_embeddings e JOIN source_chunks c ON c.id = e.chunk_id AND e.chunk_hash = c.hash) AS embedded,
              (SELECT COUNT(*) FROM page_transcripts) AS transcripts, (SELECT COUNT(*) FROM context_packs) AS packs`,
    );
    return {
      requests: r?.requests ?? 0,
      cacheRequests: r?.cache ?? 0,
      cacheHits: r?.hits ?? 0,
      fullRequests: r?.full ?? 0,
      ragRequests: r?.rag ?? 0,
      semanticRequests: r?.semantic ?? 0,
      avgContextTokens: Math.round(r?.tokens ?? 0),
      avgRetrievalMs: Math.round(r?.ms ?? 0),
      sources: idx?.sources ?? 0,
      chunks: idx?.chunks ?? 0,
      embeddedChunks: idx?.embedded ?? 0,
      transcripts: idx?.transcripts ?? 0,
      packs: idx?.packs ?? 0,
    };
  },

  async pruneLog(db: SqlDatabase, olderThan: number): Promise<void> {
    await db.runAsync('DELETE FROM retrieval_log WHERE at < ?', [olderThan]);
  },
};

export type RetrievalMetrics = {
  requests: number;
  cacheRequests: number;
  cacheHits: number;
  fullRequests: number;
  ragRequests: number;
  semanticRequests: number;
  avgContextTokens: number;
  avgRetrievalMs: number;
  sources: number;
  chunks: number;
  embeddedChunks: number;
  transcripts: number;
  packs: number;
};
