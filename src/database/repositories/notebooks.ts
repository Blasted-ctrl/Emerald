import { A4_HEIGHT, PAGE_WIDTH, type PaperTemplate } from '@/features/ink/types';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

export type NotebookSummary = {
  id: ID;
  courseId: ID | null;
  title: string;
  paperTemplate: PaperTemplate;
  coverColor: string | null;
  archivedAt: number | null;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number | null;
  /** Set while the notebook is in the trash. */
  deletedAt: number | null;
  folderId: ID | null;
  pageCount: number;
  courseName: string | null;
  courseColor: string | null;
};

export type NotebookPage = {
  id: ID;
  notebookId: ID;
  position: number;
  template: PaperTemplate;
  width: number;
  height: number;
  updatedAt: number;
};

type NotebookRow = {
  id: string;
  course_id: string | null;
  title: string;
  paper_template: string;
  cover_color: string | null;
  archived_at: number | null;
  created_at: number;
  updated_at: number;
  last_opened_at: number | null;
  deleted_at: number | null;
  folder_id: string | null;
  page_count: number;
  course_name: string | null;
  course_color: string | null;
};

type PageRow = {
  id: string;
  notebook_id: string;
  position: number;
  template: string;
  width: number;
  height: number;
  updated_at: number;
};

const mapNotebook = (r: NotebookRow): NotebookSummary => ({
  id: r.id,
  courseId: r.course_id,
  title: r.title,
  paperTemplate: r.paper_template as PaperTemplate,
  coverColor: r.cover_color,
  archivedAt: r.archived_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  lastOpenedAt: r.last_opened_at,
  deletedAt: r.deleted_at ?? null,
  folderId: r.folder_id ?? null,
  pageCount: r.page_count,
  courseName: r.course_name,
  courseColor: r.course_color,
});

const mapPage = (r: PageRow): NotebookPage => ({
  id: r.id,
  notebookId: r.notebook_id,
  position: r.position,
  template: r.template as PaperTemplate,
  width: r.width,
  height: r.height,
  updatedAt: r.updated_at,
});

const SELECT_NOTEBOOK = `
  SELECT n.*, c.name AS course_name, c.color AS course_color,
         (SELECT COUNT(*) FROM notebook_pages p WHERE p.notebook_id = n.id) AS page_count
  FROM notebooks n LEFT JOIN courses c ON c.id = n.course_id`;

export type NotebookInput = { title: string; courseId: ID | null; paperTemplate: PaperTemplate };

export function validateNotebook(input: NotebookInput): string | null {
  if (!input.title.trim()) return 'Give the notebook a title';
  if (input.title.trim().length > 160) return 'Keep the title under 160 characters';
  return null;
}

export const notebooksRepo = {
  async list(db: SqlDatabase, opts: { courseId?: ID; includeArchived?: boolean } = {}): Promise<NotebookSummary[]> {
    const where: string[] = [];
    const params: string[] = [];
    // The trash is only listed by the notes library.
    where.push('n.deleted_at IS NULL');
    if (!opts.includeArchived) where.push('n.archived_at IS NULL');
    if (opts.courseId) {
      where.push('n.course_id = ?');
      params.push(opts.courseId);
    }
    const rows = await db.getAllAsync<NotebookRow>(
      `${SELECT_NOTEBOOK} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY COALESCE(n.last_opened_at, n.updated_at) DESC`,
      params,
    );
    return rows.map(mapNotebook);
  },

  async get(db: SqlDatabase, id: ID): Promise<NotebookSummary | null> {
    const row = await db.getFirstAsync<NotebookRow>(`${SELECT_NOTEBOOK} WHERE n.id = ?`, [id]);
    return row ? mapNotebook(row) : null;
  },

  /** Creates the notebook with its first page in one transaction. */
  async create(db: SqlDatabase, input: NotebookInput & { folderId?: ID | null }, now = Date.now()): Promise<ID> {
    const error = validateNotebook(input);
    if (error) throw new Error(error);
    const id = createId(now);
    await db.transaction(async () => {
      await db.runAsync(
        `INSERT INTO notebooks (id, course_id, title, paper_template, created_at, updated_at, last_opened_at, folder_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.courseId, input.title.trim(), input.paperTemplate, now, now, now, input.folderId ?? null],
      );
      await db.runAsync(
        `INSERT INTO notebook_pages (id, notebook_id, position, template, width, height, created_at, updated_at)
         VALUES (?, ?, 0, ?, ?, ?, ?, ?)`,
        [createId(now), id, input.paperTemplate, PAGE_WIDTH, A4_HEIGHT, now, now],
      );
    });
    return id;
  },

  async update(db: SqlDatabase, id: ID, input: NotebookInput, now = Date.now()): Promise<void> {
    const error = validateNotebook(input);
    if (error) throw new Error(error);
    await db.runAsync(
      'UPDATE notebooks SET title = ?, course_id = ?, paper_template = ?, updated_at = ? WHERE id = ?',
      [input.title.trim(), input.courseId, input.paperTemplate, now, id],
    );
  },

  async markOpened(db: SqlDatabase, id: ID, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE notebooks SET last_opened_at = ? WHERE id = ?', [now, id]);
  },

  async setArchived(db: SqlDatabase, id: ID, archived: boolean, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE notebooks SET archived_at = ?, updated_at = ? WHERE id = ?', [archived ? now : null, now, id]);
  },

  /**
   * Permanently deletes the notebook with all its pages, strokes and text
   * (cascade). The app moves notebooks to the trash instead; this is for the
   * trash's permanent delete and tests.
   */
  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM notebooks WHERE id = ?', [id]);
  },

  async strokeCount(db: SqlDatabase, id: ID): Promise<number> {
    const row = await db.getFirstAsync<{ n: number }>(
      'SELECT COUNT(*) AS n FROM strokes s JOIN notebook_pages p ON p.id = s.page_id WHERE p.notebook_id = ?',
      [id],
    );
    return row?.n ?? 0;
  },

  async listPages(db: SqlDatabase, notebookId: ID): Promise<NotebookPage[]> {
    const rows = await db.getAllAsync<PageRow>(
      'SELECT * FROM notebook_pages WHERE notebook_id = ? ORDER BY position',
      [notebookId],
    );
    return rows.map(mapPage);
  },

  async listPagesById(db: SqlDatabase, ids: readonly ID[]): Promise<NotebookPage[]> {
    if (!ids.length) return [];
    const rows = await db.getAllAsync<PageRow>(
      `SELECT * FROM notebook_pages WHERE id IN (${ids.map(() => '?').join(', ')})`,
      [...ids],
    );
    return rows.map(mapPage);
  },

  /** Inserts a blank page after `afterPosition` (or at the end) and returns its id. */
  async addPage(
    db: SqlDatabase,
    notebookId: ID,
    template: PaperTemplate,
    afterPosition?: number,
    now = Date.now(),
  ): Promise<ID> {
    const id = createId(now);
    await db.transaction(async () => {
      const max = await db.getFirstAsync<{ m: number | null }>(
        'SELECT MAX(position) AS m FROM notebook_pages WHERE notebook_id = ?',
        [notebookId],
      );
      const position = afterPosition == null ? (max?.m ?? -1) + 1 : afterPosition + 1;
      await db.runAsync('UPDATE notebook_pages SET position = position + 1 WHERE notebook_id = ? AND position >= ?', [
        notebookId,
        position,
      ]);
      await db.runAsync(
        `INSERT INTO notebook_pages (id, notebook_id, position, template, width, height, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, notebookId, position, template, PAGE_WIDTH, A4_HEIGHT, now, now],
      );
      await db.runAsync('UPDATE notebooks SET updated_at = ? WHERE id = ?', [now, notebookId]);
    });
    return id;
  },

  /** Copies a page with its strokes and text right after the original. */
  async duplicatePage(db: SqlDatabase, pageId: ID, now = Date.now()): Promise<ID> {
    const page = await db.getFirstAsync<PageRow>('SELECT * FROM notebook_pages WHERE id = ?', [pageId]);
    if (!page) throw new Error('Page not found');
    const newId = createId(now);
    await db.transaction(async () => {
      await db.runAsync('UPDATE notebook_pages SET position = position + 1 WHERE notebook_id = ? AND position > ?', [
        page.notebook_id,
        page.position,
      ]);
      await db.runAsync(
        `INSERT INTO notebook_pages (id, notebook_id, position, template, width, height, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [newId, page.notebook_id, page.position + 1, page.template, page.width, page.height, now, now],
      );
      const strokes = await db.getAllAsync<{ id: string }>('SELECT id FROM strokes WHERE page_id = ?', [pageId]);
      for (const s of strokes) {
        await db.runAsync(
          `INSERT INTO strokes (id, page_id, tool, color, width, opacity, points, min_x, min_y, max_x, max_y, z, created_at)
           SELECT ?, ?, tool, color, width, opacity, points, min_x, min_y, max_x, max_y, z, created_at FROM strokes WHERE id = ?`,
          [createId(now), newId, s.id],
        );
      }
      const elements = await db.getAllAsync<{ id: string }>('SELECT id FROM page_elements WHERE page_id = ?', [pageId]);
      for (const e of elements) {
        await db.runAsync(
          `INSERT INTO page_elements (id, page_id, kind, data, z, created_at, updated_at)
           SELECT ?, ?, kind, data, z, ?, ? FROM page_elements WHERE id = ?`,
          [createId(now), newId, now, now, e.id],
        );
      }
      // Images share the stored file; it is only deleted once no page uses it.
      const images = await db.getAllAsync<{ id: string }>('SELECT id FROM page_images WHERE page_id = ?', [pageId]);
      for (const img of images) {
        await db.runAsync(
          `INSERT INTO page_images (id, page_id, file_path, x, y, width, height, rotation, z, created_at, updated_at)
           SELECT ?, ?, file_path, x, y, width, height, rotation, z, ?, ? FROM page_images WHERE id = ?`,
          [createId(now), newId, now, now, img.id],
        );
      }
    });
    return newId;
  },

  /** Deletes a page and closes the gap. The last remaining page cannot be deleted. */
  async deletePage(db: SqlDatabase, pageId: ID): Promise<void> {
    const page = await db.getFirstAsync<PageRow>('SELECT * FROM notebook_pages WHERE id = ?', [pageId]);
    if (!page) return;
    const count = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM notebook_pages WHERE notebook_id = ?', [
      page.notebook_id,
    ]);
    if ((count?.n ?? 0) <= 1) throw new Error('A notebook needs at least one page');
    await db.transaction(async () => {
      await db.runAsync('DELETE FROM notebook_pages WHERE id = ?', [pageId]);
      await db.runAsync('UPDATE notebook_pages SET position = position - 1 WHERE notebook_id = ? AND position > ?', [
        page.notebook_id,
        page.position,
      ]);
    });
  },

  /** Moves a page to `toIndex` (0-based), shifting the pages in between. */
  async movePage(db: SqlDatabase, pageId: ID, toIndex: number): Promise<void> {
    const page = await db.getFirstAsync<PageRow>('SELECT * FROM notebook_pages WHERE id = ?', [pageId]);
    if (!page) return;
    const pages = await db.getAllAsync<{ id: string }>(
      'SELECT id FROM notebook_pages WHERE notebook_id = ? ORDER BY position',
      [page.notebook_id],
    );
    const ids = pages.map((p) => p.id).filter((id) => id !== pageId);
    const target = Math.max(0, Math.min(ids.length, toIndex));
    ids.splice(target, 0, pageId);
    await db.transaction(async () => {
      for (let i = 0; i < ids.length; i++) {
        await db.runAsync('UPDATE notebook_pages SET position = ? WHERE id = ?', [i, ids[i]!]);
      }
    });
  },

  async setPageTemplate(db: SqlDatabase, pageId: ID, template: PaperTemplate, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE notebook_pages SET template = ?, updated_at = ? WHERE id = ?', [template, now, pageId]);
  },
};
