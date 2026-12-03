import { newSrsState, reviewCard, type Grade, type SrsState } from '@/features/flashcards/srs';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

export type RecallCover = {
  id: string;
  notebookId: string;
  pageId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Lasso outline in page units (flat x,y list), when the cover came from a lasso. */
  outline: number[] | null;
  label: string;
  srs: SrsState;
  dueAt: number;
  reviews: number;
  lastGrade: Grade | null;
};

type Row = {
  id: string;
  notebook_id: string;
  page_id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  outline: string | null;
  label: string;
  srs: string;
  due_at: number;
  reviews: number;
  last_grade: number | null;
};

const map = (r: Row): RecallCover => ({
  id: r.id,
  notebookId: r.notebook_id,
  pageId: r.page_id,
  x: r.x,
  y: r.y,
  width: r.width,
  height: r.height,
  outline: r.outline ? (JSON.parse(r.outline) as number[]) : null,
  label: r.label,
  srs: JSON.parse(r.srs) as SrsState,
  dueAt: r.due_at,
  reviews: r.reviews,
  lastGrade: (r.last_grade as Grade | null) ?? null,
});

export type DueNotebook = { notebookId: string; title: string; courseColor: string | null; due: number; firstPageIndex: number };

export const recallRepo = {
  async forNotebook(db: SqlDatabase, notebookId: string): Promise<RecallCover[]> {
    const rows = await db.getAllAsync<Row>('SELECT * FROM recall_covers WHERE notebook_id = ? ORDER BY created_at', [notebookId]);
    return rows.map(map);
  },

  async create(
    db: SqlDatabase,
    input: { notebookId: string; pageId: string; x: number; y: number; width: number; height: number; outline?: number[] | null; label?: string },
    now = Date.now(),
  ): Promise<string> {
    if (!(input.width > 1 && input.height > 1)) throw new Error('Select some ink to cover first.');
    const id = createId(now);
    const srs = newSrsState(now);
    await db.runAsync(
      `INSERT INTO recall_covers (id, notebook_id, page_id, x, y, width, height, outline, label, srs, due_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.notebookId,
        input.pageId,
        input.x,
        input.y,
        input.width,
        input.height,
        input.outline && input.outline.length >= 6 ? JSON.stringify(input.outline.map((v) => Math.round(v * 10) / 10)) : null,
        (input.label ?? '').trim(),
        JSON.stringify(srs),
        srs.dueAt,
        now,
      ],
    );
    return id;
  },

  async setLabel(db: SqlDatabase, id: string, label: string): Promise<void> {
    await db.runAsync('UPDATE recall_covers SET label = ? WHERE id = ?', [label.trim(), id]);
  },

  /** Rates one recall attempt and schedules the next with FSRS. */
  async review(db: SqlDatabase, id: string, grade: Grade, now = Date.now()): Promise<RecallCover> {
    const row = await db.getFirstAsync<Row>('SELECT * FROM recall_covers WHERE id = ?', [id]);
    if (!row) throw new Error('Cover not found.');
    const { next } = await reviewCard(id, JSON.parse(row.srs) as SrsState, grade, now);
    await db.runAsync('UPDATE recall_covers SET srs = ?, due_at = ?, reviews = reviews + 1, last_grade = ? WHERE id = ?', [
      JSON.stringify(next),
      next.dueAt,
      grade,
      id,
    ]);
    return map({ ...row, srs: JSON.stringify(next), due_at: next.dueAt, reviews: row.reviews + 1, last_grade: grade });
  },

  async remove(db: SqlDatabase, id: string): Promise<void> {
    await db.runAsync('DELETE FROM recall_covers WHERE id = ?', [id]);
  },

  /** Notebooks with covers due now, most due first, with the first page that has one. */
  async dueByNotebook(db: SqlDatabase, now = Date.now()): Promise<DueNotebook[]> {
    return db.getAllAsync<DueNotebook>(
      `SELECT r.notebook_id AS notebookId, n.title, c.color AS courseColor, COUNT(*) AS due,
              MIN(p.position) AS firstPageIndex
         FROM recall_covers r
         JOIN notebooks n ON n.id = r.notebook_id
         JOIN notebook_pages p ON p.id = r.page_id
         LEFT JOIN courses c ON c.id = n.course_id
        WHERE r.due_at <= ? AND n.deleted_at IS NULL
        GROUP BY r.notebook_id ORDER BY due DESC`,
      [now],
    );
  },
};
