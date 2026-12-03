import type { SqlDatabase } from '@/database/types';
import { sourcesRepo } from '@/database/repositories/sources';
import type { ID } from '@/types/models';

import { chunkPages, contentHashOf, type PageText } from './chunking';
import type { Reliability, SourceKind } from './citations';

/**
 * Turns documents and notebooks into indexed sources.
 *
 * - PDFs: the text extracted per page (document_page_text). Provenance
 *   'pdf-text', reliability 'course' (imported material).
 * - Notebooks: typed text boxes per page ('typed-notes', the student's own
 *   words) plus, when the student turned it on, the AI reading of the
 *   handwriting ('ai-transcript', marked as possibly wrong).
 *
 * A cheap signature per item (title, page and text counts, last edit) tells
 * the sweep what may have changed; the content hash then decides whether
 * anything is actually re-chunked.
 */

export type IndexTarget = { kind: SourceKind; refId: ID };

const DOC_SIGNATURE = `d.title || '|' || d.text_status || '|' ||
  (SELECT COUNT(*) FROM document_page_text t WHERE t.document_id = d.id) || '|' ||
  COALESCE((SELECT SUM(length(t.text)) FROM document_page_text t WHERE t.document_id = d.id), 0)`;

const NOTEBOOK_SIGNATURE = `n.title || '|' ||
  (SELECT COUNT(*) FROM notebook_pages p WHERE p.notebook_id = n.id) || '|' ||
  COALESCE((SELECT MAX(p.updated_at) FROM notebook_pages p WHERE p.notebook_id = n.id), 0) || '|' ||
  (SELECT COUNT(*) || ':' || COALESCE(MAX(e.updated_at), 0) FROM page_elements e JOIN notebook_pages p ON p.id = e.page_id
     WHERE p.notebook_id = n.id AND e.kind = 'text') || '|' ||
  (SELECT COUNT(*) || ':' || COALESCE(MAX(t.created_at), 0) FROM page_transcripts t JOIN notebook_pages p ON p.id = t.page_id
     WHERE p.notebook_id = n.id)`;

export type IndexPlan = {
  /** Items whose signature changed or that were never indexed. */
  toIndex: (IndexTarget & { needsExtraction: boolean })[];
  /** Sources whose item was deleted or moved to the trash. */
  toRemove: ID[];
};

/** Compares every live item with its source. Cheap: one query per kind. */
export async function planIndexing(db: SqlDatabase): Promise<IndexPlan> {
  const items = await db.getAllAsync<{ kind: SourceKind; ref_id: string; sig: string; status: string | null }>(
    `SELECT 'document' AS kind, d.id AS ref_id, ${DOC_SIGNATURE} AS sig, d.text_status AS status
     FROM documents d WHERE d.deleted_at IS NULL AND d.text_status IN ('unknown', 'indexed')
     UNION ALL
     SELECT 'notebook', n.id, ${NOTEBOOK_SIGNATURE}, NULL FROM notebooks n WHERE n.deleted_at IS NULL`,
  );
  const sources = await db.getAllAsync<{ id: string; kind: SourceKind; ref_id: string; signature: string }>(
    'SELECT id, kind, ref_id, signature FROM sources',
  );
  const bySig = new Map(sources.map((s) => [`${s.kind}:${s.ref_id}`, s]));
  const live = new Set(items.map((i) => `${i.kind}:${i.ref_id}`));
  return {
    toIndex: items
      .filter((i) => bySig.get(`${i.kind}:${i.ref_id}`)?.signature !== i.sig)
      .map((i) => ({ kind: i.kind, refId: i.ref_id, needsExtraction: i.status === 'unknown' })),
    toRemove: sources.filter((s) => !live.has(`${s.kind}:${s.ref_id}`)).map((s) => s.id),
  };
}

type Collected = { title: string; signature: string; pages: PageText[]; origin: string; reliability: Reliability };

async function collectDocument(db: SqlDatabase, id: ID): Promise<Collected | null> {
  const doc = await db.getFirstAsync<{ title: string; sig: string }>(
    `SELECT d.title, ${DOC_SIGNATURE} AS sig FROM documents d WHERE d.id = ? AND d.deleted_at IS NULL`,
    [id],
  );
  if (!doc) return null;
  const rows = await db.getAllAsync<{ page_index: number; text: string }>(
    'SELECT page_index, text FROM document_page_text WHERE document_id = ? ORDER BY page_index',
    [id],
  );
  return {
    title: doc.title,
    signature: doc.sig,
    pages: rows.filter((r) => r.text.trim()).map((r) => ({ pageIndex: r.page_index, text: r.text, origin: 'pdf-text' })),
    origin: 'pdf-text',
    reliability: 'course',
  };
}

type TextElementData = { x?: number; y?: number; text?: string };

/** Typed text of a notebook page in reading order (top to bottom, then left to right). */
export function pageTypedText(elements: readonly { data: string }[]): string {
  const parsed = elements
    .map((e) => {
      try {
        const d = JSON.parse(e.data) as TextElementData;
        return typeof d.text === 'string' && d.text.trim() ? { x: d.x ?? 0, y: d.y ?? 0, text: d.text.trim() } : null;
      } catch {
        return null;
      }
    })
    .filter((v): v is { x: number; y: number; text: string } => !!v);
  // Boxes within 12 units vertically count as one line.
  parsed.sort((a, b) => (Math.abs(a.y - b.y) < 12 ? a.x - b.x : a.y - b.y));
  return parsed.map((p) => p.text).join('\n\n');
}

async function collectNotebook(db: SqlDatabase, id: ID): Promise<Collected | null> {
  const nb = await db.getFirstAsync<{ title: string; sig: string }>(
    `SELECT n.title, ${NOTEBOOK_SIGNATURE} AS sig FROM notebooks n WHERE n.id = ? AND n.deleted_at IS NULL`,
    [id],
  );
  if (!nb) return null;
  const pages = await db.getAllAsync<{ id: string; position: number }>(
    'SELECT id, position FROM notebook_pages WHERE notebook_id = ? ORDER BY position',
    [id],
  );
  const elements = await db.getAllAsync<{ page_id: string; data: string }>(
    `SELECT e.page_id, e.data FROM page_elements e JOIN notebook_pages p ON p.id = e.page_id
     WHERE p.notebook_id = ? AND e.kind = 'text'`,
    [id],
  );
  const transcripts = await sourcesRepo.transcripts(
    db,
    pages.map((p) => p.id),
  );
  const out: PageText[] = [];
  pages.forEach((p, index) => {
    const typed = pageTypedText(elements.filter((e) => e.page_id === p.id));
    if (typed) out.push({ pageIndex: index, pageId: p.id, text: typed, origin: 'typed-notes' });
    const t = transcripts.get(p.id);
    if (t?.text.trim()) out.push({ pageIndex: index, pageId: p.id, text: t.text, origin: 'ai-transcript' });
  });
  return { title: nb.title, signature: nb.sig, pages: out, origin: 'typed-notes', reliability: 'own' };
}

export type IndexResult = { status: 'created' | 'updated' | 'unchanged' | 'empty' | 'missing'; chunks: number; sourceId: ID | null };

/** (Re)indexes one item. A deleted or trashed item loses its source. */
export async function indexItem(db: SqlDatabase, target: IndexTarget, now = Date.now()): Promise<IndexResult> {
  const collected = target.kind === 'document' ? await collectDocument(db, target.refId) : await collectNotebook(db, target.refId);
  const existing = await sourcesRepo.get(db, target.kind, target.refId);
  if (!collected) {
    if (existing) await sourcesRepo.remove(db, existing.id);
    return { status: 'missing', chunks: 0, sourceId: null };
  }
  // Items without text still get a (chunkless) source, so their signature is
  // remembered and the sweep does not queue them again until they change.
  const chunks = chunkPages(collected.pages);
  const saved = await sourcesRepo.saveIndex(
    db,
    {
      kind: target.kind,
      refId: target.refId,
      title: collected.title,
      origin: collected.pages.some((p) => p.origin === 'ai-transcript') && !collected.pages.some((p) => p.origin !== 'ai-transcript') ? 'ai-transcript' : collected.origin,
      reliability: collected.reliability,
      signature: collected.signature,
      contentHash: contentHashOf(collected.pages),
      chunks,
    },
    now,
  );
  return { status: chunks.length ? saved.status : 'empty', chunks: chunks.length, sourceId: saved.id };
}

/** Signature of one notebook page's ink, to know when a transcript is stale. */
export async function pageInkSignature(db: SqlDatabase, pageId: ID): Promise<string> {
  const r = await db.getFirstAsync<{ n: number; m: number | null; x: number | null }>(
    'SELECT COUNT(*) AS n, MAX(created_at) AS m, SUM(min_x + max_y) AS x FROM strokes WHERE page_id = ?',
    [pageId],
  );
  return `${r?.n ?? 0}:${r?.m ?? 0}:${Math.round(r?.x ?? 0)}`;
}

/**
 * Notebook pages whose handwriting has no current transcript (for the
 * opt-in handwriting reading). Pages with very little ink are skipped.
 */
export async function pagesNeedingTranscript(db: SqlDatabase, limit = 20, minStrokes = 3): Promise<{ pageId: ID; notebookId: ID; signature: string }[]> {
  const rows = await db.getAllAsync<{ id: string; notebook_id: string; n: number; m: number | null; x: number | null; old: string | null }>(
    `SELECT p.id, p.notebook_id, COUNT(s.id) AS n, MAX(s.created_at) AS m, SUM(s.min_x + s.max_y) AS x, t.signature AS old
     FROM notebook_pages p JOIN notebooks nb ON nb.id = p.notebook_id AND nb.deleted_at IS NULL
     JOIN strokes s ON s.page_id = p.id
     LEFT JOIN page_transcripts t ON t.page_id = p.id
     GROUP BY p.id HAVING COUNT(s.id) >= ?
     ORDER BY MAX(s.created_at) DESC`,
    [minStrokes],
  );
  const out: { pageId: ID; notebookId: ID; signature: string }[] = [];
  for (const r of rows) {
    const signature = `${r.n}:${r.m ?? 0}:${Math.round(r.x ?? 0)}`;
    if (r.old === signature) continue;
    out.push({ pageId: r.id, notebookId: r.notebook_id, signature });
    if (out.length >= limit) break;
  }
  return out;
}
