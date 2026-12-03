import type { ID } from '@/types/models';

import type { SqlDatabase } from '../types';

/**
 * Recently closed notebooks and where each was left. Closing a notebook
 * records its page; opening it again without a page starts there (session
 * restore). Only the newest `KEEP` closures are kept.
 */
export type ClosedNote = {
  notebookId: ID;
  title: string;
  page: number;
  pageCount: number;
  closedAt: number;
  courseColor: string | null;
};

const KEEP = 30;

export const closedNotesRepo = {
  async record(db: SqlDatabase, notebookId: ID, page: number, now = Date.now()): Promise<void> {
    await db.runAsync(
      `INSERT INTO closed_notes (notebook_id, page, closed_at) VALUES (?, ?, ?)
       ON CONFLICT(notebook_id) DO UPDATE SET page = excluded.page, closed_at = excluded.closed_at`,
      [notebookId, Math.max(0, Math.floor(page)), now],
    );
    await db.runAsync(
      'DELETE FROM closed_notes WHERE notebook_id NOT IN (SELECT notebook_id FROM closed_notes ORDER BY closed_at DESC LIMIT ?)',
      [KEEP],
    );
  },

  /** The page to reopen at, clamped to the notebook's current length. */
  async lastPage(db: SqlDatabase, notebookId: ID): Promise<number> {
    const row = await db.getFirstAsync<{ page: number; n: number }>(
      `SELECT c.page, (SELECT COUNT(*) FROM notebook_pages p WHERE p.notebook_id = c.notebook_id) AS n
       FROM closed_notes c WHERE c.notebook_id = ?`,
      [notebookId],
    );
    if (!row) return 0;
    return Math.max(0, Math.min(row.page, row.n - 1));
  },

  /** Most recently closed first, skipping notebooks in the trash and any listed in `exclude` (open ones). */
  async recent(db: SqlDatabase, limit = 8, exclude: readonly ID[] = []): Promise<ClosedNote[]> {
    const rows = await db.getAllAsync<{
      notebook_id: string;
      title: string;
      page: number;
      closed_at: number;
      page_count: number;
      course_color: string | null;
    }>(
      `SELECT c.notebook_id, n.title, c.page, c.closed_at, co.color AS course_color,
              (SELECT COUNT(*) FROM notebook_pages p WHERE p.notebook_id = n.id) AS page_count
       FROM closed_notes c JOIN notebooks n ON n.id = c.notebook_id LEFT JOIN courses co ON co.id = n.course_id
       WHERE n.deleted_at IS NULL
       ORDER BY c.closed_at DESC LIMIT ?`,
      [limit + exclude.length],
    );
    const skip = new Set(exclude);
    return rows
      .filter((r) => !skip.has(r.notebook_id))
      .slice(0, limit)
      .map((r) => ({
        notebookId: r.notebook_id,
        title: r.title,
        page: Math.max(0, Math.min(r.page, r.page_count - 1)),
        pageCount: r.page_count,
        closedAt: r.closed_at,
        courseColor: r.course_color,
      }));
  },

  async clear(db: SqlDatabase): Promise<void> {
    await db.runAsync('DELETE FROM closed_notes');
  },
};
