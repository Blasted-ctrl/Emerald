import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase, SqlValue } from '../types';

/**
 * Links from a notebook page (a lasso region or the whole page) to another
 * notebook, a page, a document (optionally at a page) or a web address.
 * Backlinks are the same rows read from the other end.
 */
export type LinkTarget =
  | { kind: 'notebook'; id: ID }
  | { kind: 'page'; id: ID }
  | { kind: 'document'; id: ID; pageIndex?: number | null }
  | { kind: 'url'; url: string };

export type LinkRegion = { x: number; y: number; width: number; height: number };

export type NoteLinkInput = {
  sourceNotebookId: ID;
  sourcePageId: ID;
  region?: LinkRegion | null;
  target: LinkTarget;
  label?: string;
};

export type NoteLink = {
  id: ID;
  sourceNotebookId: ID;
  sourcePageId: ID;
  region: LinkRegion | null;
  target: LinkTarget;
  label: string;
  createdAt: number;
};

/** A link with both ends described for display. */
export type ResolvedLink = NoteLink & {
  sourceTitle: string;
  /** 0-based position of the source page in its notebook. */
  sourcePageIndex: number;
  sourceTrashed: boolean;
  /** "Lecture 3", "Lecture 3, page 4", "Eigenvalues.pdf, page 2" or the address. */
  targetTitle: string;
  /** For notebook and page targets: the notebook to open. */
  targetNotebookId: ID | null;
  /** For page targets: the page's position; for documents: the page to open at. */
  targetPageIndex: number | null;
  /** The target no longer exists. */
  missing: boolean;
  /** The target is in the trash. */
  trashed: boolean;
};

type LinkRow = {
  id: string;
  source_notebook_id: string;
  source_page_id: string;
  x: number | null;
  y: number | null;
  width: number | null;
  height: number | null;
  target_kind: 'notebook' | 'page' | 'document' | 'url';
  target_id: string | null;
  target_page_index: number | null;
  url: string | null;
  label: string;
  created_at: number;
};

function mapLink(r: LinkRow): NoteLink {
  const target: LinkTarget =
    r.target_kind === 'url'
      ? { kind: 'url', url: r.url ?? '' }
      : r.target_kind === 'document'
        ? { kind: 'document', id: r.target_id!, pageIndex: r.target_page_index }
        : { kind: r.target_kind, id: r.target_id! };
  return {
    id: r.id,
    sourceNotebookId: r.source_notebook_id,
    sourcePageId: r.source_page_id,
    region: r.x == null || r.y == null || r.width == null || r.height == null ? null : { x: r.x, y: r.y, width: r.width, height: r.height },
    target,
    label: r.label,
    createdAt: r.created_at,
  };
}

/**
 * Accepts web and mail addresses. A bare domain ("example.com/notes") gets
 * https://. Anything else (javascript:, file:, intent:) is refused.
 */
export function normalizeUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  if (/^https?:\/\/[^\s/?#]+/i.test(s)) return s;
  if (/^mailto:[^@\s]+@[^@\s]+\.[^@\s]+$/i.test(s)) return s;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(s)) return `https://${s}`;
  return null;
}

export function validateLink(input: NoteLinkInput): string | null {
  const t = input.target;
  if (t.kind === 'url') return normalizeUrl(t.url) ? null : 'Enter a web address such as https://example.com';
  if (!t.id) return 'Choose what to link to';
  if (t.kind === 'page' && t.id === input.sourcePageId) return 'A page cannot link to itself';
  const r = input.region;
  if (r && !(r.width > 0 && r.height > 0)) return 'The linked area is empty';
  if ((input.label ?? '').length > 200) return 'Keep the label under 200 characters';
  return null;
}

async function resolve(db: SqlDatabase, links: NoteLink[]): Promise<ResolvedLink[]> {
  if (!links.length) return [];
  const notebookIds = new Set<string>();
  const pageIds = new Set<string>();
  const documentIds = new Set<string>();
  for (const l of links) {
    notebookIds.add(l.sourceNotebookId);
    pageIds.add(l.sourcePageId);
    if (l.target.kind === 'notebook') notebookIds.add(l.target.id);
    if (l.target.kind === 'page') pageIds.add(l.target.id);
    if (l.target.kind === 'document') documentIds.add(l.target.id);
  }
  const ph = (n: number) => Array.from({ length: n }, () => '?').join(', ');
  const pages = new Map(
    (
      await db.getAllAsync<{ id: string; notebook_id: string; position: number }>(
        `SELECT id, notebook_id, position FROM notebook_pages WHERE id IN (${ph(pageIds.size)})`,
        [...pageIds],
      )
    ).map((p) => [p.id, p]),
  );
  for (const p of pages.values()) notebookIds.add(p.notebook_id);
  const notebooks = new Map(
    (
      await db.getAllAsync<{ id: string; title: string; deleted_at: number | null }>(
        `SELECT id, title, deleted_at FROM notebooks WHERE id IN (${ph(notebookIds.size)})`,
        [...notebookIds],
      )
    ).map((n) => [n.id, n]),
  );
  const documents = documentIds.size
    ? new Map(
        (
          await db.getAllAsync<{ id: string; title: string; deleted_at: number | null }>(
            `SELECT id, title, deleted_at FROM documents WHERE id IN (${ph(documentIds.size)})`,
            [...documentIds] as SqlValue[],
          )
        ).map((d) => [d.id, d]),
      )
    : new Map<string, { id: string; title: string; deleted_at: number | null }>();

  return links.map((l) => {
    const src = notebooks.get(l.sourceNotebookId);
    const srcPage = pages.get(l.sourcePageId);
    const base = {
      ...l,
      sourceTitle: src?.title ?? 'Missing notebook',
      sourcePageIndex: srcPage?.position ?? 0,
      sourceTrashed: src?.deleted_at != null,
    };
    const t = l.target;
    if (t.kind === 'url') {
      return { ...base, targetTitle: l.label || t.url, targetNotebookId: null, targetPageIndex: null, missing: false, trashed: false };
    }
    if (t.kind === 'notebook') {
      const nb = notebooks.get(t.id);
      return {
        ...base,
        targetTitle: l.label || nb?.title || 'Missing notebook',
        targetNotebookId: nb ? t.id : null,
        targetPageIndex: null,
        missing: !nb,
        trashed: nb?.deleted_at != null,
      };
    }
    if (t.kind === 'page') {
      const page = pages.get(t.id);
      const nb = page ? notebooks.get(page.notebook_id) : undefined;
      return {
        ...base,
        targetTitle: l.label || (nb && page ? `${nb.title}, page ${page.position + 1}` : 'Missing page'),
        targetNotebookId: page?.notebook_id ?? null,
        targetPageIndex: page?.position ?? null,
        missing: !page || !nb,
        trashed: nb?.deleted_at != null,
      };
    }
    const doc = documents.get(t.id);
    const page = t.pageIndex ?? null;
    return {
      ...base,
      targetTitle: l.label || (doc ? (page != null ? `${doc.title}, page ${page + 1}` : doc.title) : 'Missing document'),
      targetNotebookId: null,
      targetPageIndex: page,
      missing: !doc,
      trashed: doc?.deleted_at != null,
    };
  });
}

const byPosition = (a: ResolvedLink, b: ResolvedLink) =>
  a.sourceTitle.localeCompare(b.sourceTitle) || a.sourcePageIndex - b.sourcePageIndex || (a.region?.y ?? 0) - (b.region?.y ?? 0) || a.createdAt - b.createdAt;

export const noteLinksRepo = {
  async create(db: SqlDatabase, input: NoteLinkInput, now = Date.now()): Promise<ID> {
    const error = validateLink(input);
    if (error) throw new Error(error);
    const page = await db.getFirstAsync<{ notebook_id: string }>('SELECT notebook_id FROM notebook_pages WHERE id = ?', [input.sourcePageId]);
    if (!page || page.notebook_id !== input.sourceNotebookId) throw new Error('The page to link from was not found');
    const id = createId(now);
    const t = input.target;
    const r = input.region ?? null;
    await db.runAsync(
      `INSERT INTO note_links (id, source_notebook_id, source_page_id, x, y, width, height, target_kind, target_id, target_page_index, url, label, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.sourceNotebookId,
        input.sourcePageId,
        r?.x ?? null,
        r?.y ?? null,
        r?.width ?? null,
        r?.height ?? null,
        t.kind,
        t.kind === 'url' ? null : t.id,
        t.kind === 'document' ? (t.pageIndex ?? null) : null,
        t.kind === 'url' ? normalizeUrl(t.url) : null,
        (input.label ?? '').trim(),
        now,
      ],
    );
    return id;
  },

  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM note_links WHERE id = ?', [id]);
  },

  async get(db: SqlDatabase, id: ID): Promise<ResolvedLink | null> {
    const row = await db.getFirstAsync<LinkRow>('SELECT * FROM note_links WHERE id = ?', [id]);
    return row ? ((await resolve(db, [mapLink(row)]))[0] ?? null) : null;
  },

  /** Links that start in this notebook, in page order. */
  async outgoing(db: SqlDatabase, notebookId: ID): Promise<ResolvedLink[]> {
    const rows = await db.getAllAsync<LinkRow>('SELECT * FROM note_links WHERE source_notebook_id = ? ORDER BY created_at', [notebookId]);
    return (await resolve(db, rows.map(mapLink))).sort(byPosition);
  },

  /** Links that point at this notebook or at any of its pages, from anywhere (including itself). */
  async backlinksToNotebook(db: SqlDatabase, notebookId: ID): Promise<ResolvedLink[]> {
    const rows = await db.getAllAsync<LinkRow>(
      `SELECT * FROM note_links
       WHERE (target_kind = 'notebook' AND target_id = ?)
          OR (target_kind = 'page' AND target_id IN (SELECT id FROM notebook_pages WHERE notebook_id = ?))
       ORDER BY created_at`,
      [notebookId, notebookId],
    );
    return (await resolve(db, rows.map(mapLink))).sort(byPosition);
  },

  async backlinksToDocument(db: SqlDatabase, documentId: ID): Promise<ResolvedLink[]> {
    const rows = await db.getAllAsync<LinkRow>("SELECT * FROM note_links WHERE target_kind = 'document' AND target_id = ? ORDER BY created_at", [
      documentId,
    ]);
    return (await resolve(db, rows.map(mapLink))).sort(byPosition);
  },

  /** Every link, for exports. */
  async all(db: SqlDatabase): Promise<ResolvedLink[]> {
    const rows = await db.getAllAsync<LinkRow>('SELECT * FROM note_links ORDER BY created_at');
    return resolve(db, rows.map(mapLink));
  },
};
