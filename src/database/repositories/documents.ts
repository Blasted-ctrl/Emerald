import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

export type PageSize = { width: number; height: number };

export type DocumentSummary = {
  id: ID;
  courseId: ID | null;
  title: string;
  fileName: string;
  filePath: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  pageSizes: PageSize[];
  lastPage: number;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number | null;
  /** Set while the document is in the trash. */
  deletedAt: number | null;
  folderId: ID | null;
  /** SHA-256 of the original file, used to spot duplicate imports. Null for imports made before hashing. */
  contentHash: string | null;
  courseName: string | null;
  courseColor: string | null;
  annotatedPages: number;
};

export type Bookmark = { id: ID; documentId: ID; pageIndex: number; label: string; createdAt: number };

type DocRow = {
  id: string;
  course_id: string | null;
  title: string;
  file_name: string;
  file_path: string;
  mime_type: string;
  size_bytes: number;
  page_count: number | null;
  page_sizes: string | null;
  last_page: number;
  created_at: number;
  updated_at: number;
  last_opened_at: number | null;
  deleted_at?: number | null;
  folder_id?: string | null;
  content_hash?: string | null;
  course_name: string | null;
  course_color: string | null;
  annotated_pages: number;
};

function parseSizes(json: string | null): PageSize[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as PageSize[];
    return Array.isArray(v) ? v.filter((s) => s && s.width > 0 && s.height > 0) : [];
  } catch {
    return [];
  }
}

const mapDoc = (r: DocRow): DocumentSummary => ({
  id: r.id,
  courseId: r.course_id,
  title: r.title,
  fileName: r.file_name,
  filePath: r.file_path,
  mimeType: r.mime_type,
  sizeBytes: r.size_bytes,
  pageCount: r.page_count ?? 0,
  pageSizes: parseSizes(r.page_sizes),
  lastPage: r.last_page,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  lastOpenedAt: r.last_opened_at,
  deletedAt: r.deleted_at ?? null,
  folderId: r.folder_id ?? null,
  contentHash: r.content_hash ?? null,
  courseName: r.course_name,
  courseColor: r.course_color,
  annotatedPages: r.annotated_pages,
});

const SELECT_DOC = `
  SELECT d.*, c.name AS course_name, c.color AS course_color,
         (SELECT COUNT(DISTINCT page_index) FROM pdf_annotations a WHERE a.document_id = d.id) AS annotated_pages
  FROM documents d LEFT JOIN courses c ON c.id = d.course_id`;

export type NewDocument = {
  id?: ID;
  title: string;
  fileName: string;
  filePath: string;
  mimeType: string;
  sizeBytes: number;
  pageSizes: PageSize[];
  courseId: ID | null;
  folderId?: ID | null;
  contentHash?: string | null;
};

export type DuplicateMatch = { id: ID; title: string; deletedAt: number | null };

export const documentsRepo = {
  /** Documents not in the trash (the trash is listed by the notes library). */
  async list(db: SqlDatabase, opts: { courseId?: ID } = {}): Promise<DocumentSummary[]> {
    const rows = await db.getAllAsync<DocRow>(
      `${SELECT_DOC} WHERE d.deleted_at IS NULL ${opts.courseId ? 'AND d.course_id = ?' : ''}
       ORDER BY COALESCE(d.last_opened_at, d.created_at) DESC`,
      opts.courseId ? [opts.courseId] : [],
    );
    return rows.map(mapDoc);
  },

  async get(db: SqlDatabase, id: ID): Promise<DocumentSummary | null> {
    const row = await db.getFirstAsync<DocRow>(`${SELECT_DOC} WHERE d.id = ?`, [id]);
    return row ? mapDoc(row) : null;
  },

  async create(db: SqlDatabase, doc: NewDocument, now = Date.now()): Promise<ID> {
    const id = doc.id ?? createId(now);
    await db.runAsync(
      `INSERT INTO documents (id, course_id, title, file_name, file_path, mime_type, size_bytes, page_count, page_sizes, created_at, updated_at, folder_id, content_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        doc.courseId,
        doc.title.trim() || doc.fileName,
        doc.fileName,
        doc.filePath,
        doc.mimeType,
        doc.sizeBytes,
        doc.pageSizes.length,
        JSON.stringify(doc.pageSizes),
        now,
        now,
        doc.folderId ?? null,
        doc.contentHash ?? null,
      ],
    );
    return id;
  },

  async update(db: SqlDatabase, id: ID, patch: { title: string; courseId: ID | null }, now = Date.now()) {
    if (!patch.title.trim()) throw new Error('Give the document a title');
    await db.runAsync('UPDATE documents SET title = ?, course_id = ?, updated_at = ? WHERE id = ?', [
      patch.title.trim(),
      patch.courseId,
      now,
      id,
    ]);
  },

  async markOpened(db: SqlDatabase, id: ID, page: number, now = Date.now()) {
    await db.runAsync('UPDATE documents SET last_opened_at = ?, last_page = ? WHERE id = ?', [now, page, id]);
  },

  /**
   * Finds a stored copy of a file by its SHA-256, including copies in the
   * trash (so the user can be offered to restore it instead).
   */
  async findByHash(db: SqlDatabase, hash: string): Promise<DuplicateMatch | null> {
    return db.getFirstAsync<DuplicateMatch>(
      `SELECT id, title, deleted_at AS deletedAt FROM documents WHERE content_hash = ?
       ORDER BY deleted_at IS NOT NULL, created_at LIMIT 1`,
      [hash],
    );
  },

  /** Documents imported before hashing that have this exact size: the only ones that could match a new file. */
  async listUnhashed(db: SqlDatabase, sizeBytes: number): Promise<{ id: ID; filePath: string }[]> {
    return db.getAllAsync<{ id: ID; filePath: string }>(
      'SELECT id, file_path AS filePath FROM documents WHERE content_hash IS NULL AND size_bytes = ?',
      [sizeBytes],
    );
  },

  async setHash(db: SqlDatabase, id: ID, hash: string) {
    await db.runAsync('UPDATE documents SET content_hash = ? WHERE id = ?', [hash, id]);
  },

  /**
   * Permanently deletes the record (annotations and bookmarks cascade). The
   * app moves documents to the trash instead; see notesLibraryRepo.purge.
   */
  async remove(db: SqlDatabase, id: ID) {
    await db.runAsync('DELETE FROM documents WHERE id = ?', [id]);
  },

  async listBookmarks(db: SqlDatabase, documentId: ID): Promise<Bookmark[]> {
    return db.getAllAsync<Bookmark>(
      `SELECT id, document_id AS documentId, page_index AS pageIndex, label, created_at AS createdAt
       FROM document_bookmarks WHERE document_id = ? ORDER BY page_index`,
      [documentId],
    );
  },

  /** Adds a bookmark for the page, or removes it if one exists. Returns true when added. */
  async toggleBookmark(db: SqlDatabase, documentId: ID, pageIndex: number, label = '', now = Date.now()): Promise<boolean> {
    const existing = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM document_bookmarks WHERE document_id = ? AND page_index = ?',
      [documentId, pageIndex],
    );
    if (existing) {
      await db.runAsync('DELETE FROM document_bookmarks WHERE id = ?', [existing.id]);
      return false;
    }
    await db.runAsync(
      'INSERT INTO document_bookmarks (id, document_id, page_index, label, created_at) VALUES (?, ?, ?, ?, ?)',
      [createId(now), documentId, pageIndex, label, now],
    );
    return true;
  },

  async getPageText(db: SqlDatabase, documentId: ID): Promise<Map<number, string>> {
    const rows = await db.getAllAsync<{ page_index: number; text: string }>(
      'SELECT page_index, text FROM document_page_text WHERE document_id = ?',
      [documentId],
    );
    return new Map(rows.map((r) => [r.page_index, r.text]));
  },

  async savePageText(db: SqlDatabase, documentId: ID, pageIndex: number, text: string) {
    await db.runAsync(
      `INSERT INTO document_page_text (document_id, page_index, text) VALUES (?, ?, ?)
       ON CONFLICT(document_id, page_index) DO UPDATE SET text = excluded.text`,
      [documentId, pageIndex, text],
    );
  },

  async setTextStatus(db: SqlDatabase, documentId: ID, status: 'unknown' | 'indexed' | 'none' | 'unsupported') {
    await db.runAsync('UPDATE documents SET text_status = ? WHERE id = ?', [status, documentId]);
  },

  async textStatus(db: SqlDatabase, documentId: ID): Promise<string> {
    const r = await db.getFirstAsync<{ text_status: string }>('SELECT text_status FROM documents WHERE id = ?', [documentId]);
    return r?.text_status ?? 'unknown';
  },
};

/** Finds pages containing the query (case-insensitive) with a short snippet. */
export function searchPageText(texts: Map<number, string>, query: string, limit = 100): { pageIndex: number; snippet: string; count: number }[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const out: { pageIndex: number; snippet: string; count: number }[] = [];
  for (const [pageIndex, text] of [...texts.entries()].sort((a, b) => a[0] - b[0])) {
    const lower = text.toLowerCase();
    let at = lower.indexOf(q);
    if (at < 0) continue;
    const first = at;
    let count = 0;
    while (at >= 0) {
      count++;
      at = lower.indexOf(q, at + q.length);
    }
    const start = Math.max(0, first - 40);
    const snippet = (start > 0 ? '…' : '') + text.slice(start, first + q.length + 60).replace(/\s+/g, ' ').trim();
    out.push({ pageIndex, snippet, count });
    if (out.length >= limit) break;
  }
  return out;
}
