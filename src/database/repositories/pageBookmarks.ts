import type { ID } from '@/types/models';

import type { SqlDatabase } from '../types';

/**
 * Page bookmarks. A notebook's bookmarks, in page order, are its outline:
 * a bookmark with a title reads as a heading ("Eigenvectors"), one without
 * as "Page 7".
 */
export type PageBookmark = {
  pageId: ID;
  notebookId: ID;
  title: string;
  /** 0-based page position. */
  pageIndex: number;
  createdAt: number;
};

type Row = { page_id: string; notebook_id: string; title: string; position: number; created_at: number };

const MAX_TITLE = 120;

export function outlineLabel(b: Pick<PageBookmark, 'title' | 'pageIndex'>): string {
  return b.title.trim() || `Page ${b.pageIndex + 1}`;
}

export const pageBookmarksRepo = {
  async forNotebook(db: SqlDatabase, notebookId: ID): Promise<PageBookmark[]> {
    const rows = await db.getAllAsync<Row>(
      `SELECT b.page_id, b.notebook_id, b.title, p.position, b.created_at
       FROM page_bookmarks b JOIN notebook_pages p ON p.id = b.page_id
       WHERE b.notebook_id = ? ORDER BY p.position`,
      [notebookId],
    );
    return rows.map((r) => ({ pageId: r.page_id, notebookId: r.notebook_id, title: r.title, pageIndex: r.position, createdAt: r.created_at }));
  },

  /** Bookmarks the page, or updates its title when it is already bookmarked. */
  async set(db: SqlDatabase, pageId: ID, title = '', now = Date.now()): Promise<void> {
    const page = await db.getFirstAsync<{ notebook_id: string }>('SELECT notebook_id FROM notebook_pages WHERE id = ?', [pageId]);
    if (!page) throw new Error('Page not found');
    const clean = title.trim().replace(/\s+/g, ' ');
    if (clean.length > MAX_TITLE) throw new Error(`Keep the title under ${MAX_TITLE} characters`);
    await db.runAsync(
      `INSERT INTO page_bookmarks (page_id, notebook_id, title, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(page_id) DO UPDATE SET title = excluded.title`,
      [pageId, page.notebook_id, clean, now],
    );
  },

  async remove(db: SqlDatabase, pageId: ID): Promise<void> {
    await db.runAsync('DELETE FROM page_bookmarks WHERE page_id = ?', [pageId]);
  },

  /** Adds or removes the bookmark; returns whether the page is bookmarked afterwards. */
  async toggle(db: SqlDatabase, pageId: ID, now = Date.now()): Promise<boolean> {
    const existing = await db.getFirstAsync<{ page_id: string }>('SELECT page_id FROM page_bookmarks WHERE page_id = ?', [pageId]);
    if (existing) {
      await this.remove(db, pageId);
      return false;
    }
    await this.set(db, pageId, '', now);
    return true;
  },
};
