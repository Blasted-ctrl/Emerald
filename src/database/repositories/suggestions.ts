import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

/**
 * Ask Emerald answers and live-assistance notes. They live in their own
 * table and are drawn in their own layer: nothing here ever touches strokes
 * or page elements.
 */

export type SuggestionScope = 'selection' | 'page' | 'notebook' | 'folder' | 'document';
export type SuggestionStatus = 'pending' | 'streaming' | 'complete' | 'error' | 'stopped';
export type Anchor = { x: number; y: number; width: number; height: number };

export type Suggestion = {
  id: ID;
  origin: 'ask' | 'live';
  scope: SuggestionScope;
  action: string;
  question: string;
  notebookId: ID | null;
  pageId: ID | null;
  documentId: ID | null;
  pageIndex: number | null;
  folderId: ID | null;
  anchor: Anchor | null;
  body: string;
  /** JSON array of SourceRef (see features/sources/citations). */
  refs: string;
  status: SuggestionStatus;
  strategy: string | null;
  model: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  error: string | null;
  dismissedAt: number | null;
  createdAt: number;
  updatedAt: number;
};

type Row = {
  id: string;
  origin: 'ask' | 'live';
  scope: SuggestionScope;
  action: string;
  question: string;
  notebook_id: string | null;
  page_id: string | null;
  document_id: string | null;
  page_index: number | null;
  folder_id: string | null;
  x: number | null;
  y: number | null;
  width: number | null;
  height: number | null;
  body: string;
  refs: string;
  status: SuggestionStatus;
  strategy: string | null;
  model: string | null;
  tokens_in: number | null;
  tokens_out: number | null;
  error: string | null;
  dismissed_at: number | null;
  created_at: number;
  updated_at: number;
};

const map = (r: Row): Suggestion => ({
  id: r.id,
  origin: r.origin,
  scope: r.scope,
  action: r.action,
  question: r.question,
  notebookId: r.notebook_id,
  pageId: r.page_id,
  documentId: r.document_id,
  pageIndex: r.page_index,
  folderId: r.folder_id,
  anchor: r.x != null && r.y != null && r.width != null && r.height != null ? { x: r.x, y: r.y, width: r.width, height: r.height } : null,
  body: r.body,
  refs: r.refs,
  status: r.status,
  strategy: r.strategy,
  model: r.model,
  tokensIn: r.tokens_in,
  tokensOut: r.tokens_out,
  error: r.error,
  dismissedAt: r.dismissed_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export type NewSuggestion = {
  origin: 'ask' | 'live';
  scope: SuggestionScope;
  action: string;
  question?: string;
  notebookId?: ID | null;
  pageId?: ID | null;
  documentId?: ID | null;
  pageIndex?: number | null;
  folderId?: ID | null;
  anchor?: Anchor | null;
  refs?: string;
  strategy?: string | null;
  body?: string;
  status?: SuggestionStatus;
};

export type SuggestionResult = {
  body: string;
  status: Exclude<SuggestionStatus, 'pending'>;
  refs?: string;
  model?: string | null;
  tokensIn?: number | null;
  tokensOut?: number | null;
  error?: string | null;
  strategy?: string | null;
};

export const suggestionsRepo = {
  async create(db: SqlDatabase, s: NewSuggestion, now = Date.now()): Promise<ID> {
    const id = createId(now);
    const a = s.anchor ?? null;
    await db.runAsync(
      `INSERT INTO suggestions (id, origin, scope, action, question, notebook_id, page_id, document_id, page_index, folder_id,
         x, y, width, height, body, refs, status, strategy, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        s.origin,
        s.scope,
        s.action,
        s.question ?? '',
        s.notebookId ?? null,
        s.pageId ?? null,
        s.documentId ?? null,
        s.pageIndex ?? null,
        s.folderId ?? null,
        a?.x ?? null,
        a?.y ?? null,
        a?.width ?? null,
        a?.height ?? null,
        s.body ?? '',
        s.refs ?? '[]',
        s.status ?? 'pending',
        s.strategy ?? null,
        now,
        now,
      ],
    );
    return id;
  },

  async get(db: SqlDatabase, id: ID): Promise<Suggestion | null> {
    const r = await db.getFirstAsync<Row>('SELECT * FROM suggestions WHERE id = ?', [id]);
    return r ? map(r) : null;
  },

  async setPrepared(db: SqlDatabase, id: ID, patch: { refs: string; strategy: string | null }, now = Date.now()): Promise<void> {
    await db.runAsync(`UPDATE suggestions SET refs = ?, strategy = ?, status = 'streaming', updated_at = ? WHERE id = ?`, [patch.refs, patch.strategy, now, id]);
  },

  async finish(db: SqlDatabase, id: ID, r: SuggestionResult, now = Date.now()): Promise<void> {
    await db.runAsync(
      `UPDATE suggestions SET body = ?, status = ?, refs = COALESCE(?, refs), model = COALESCE(?, model), tokens_in = ?, tokens_out = ?,
         error = ?, strategy = COALESCE(?, strategy), updated_at = ? WHERE id = ?`,
      [r.body, r.status, r.refs ?? null, r.model ?? null, r.tokensIn ?? null, r.tokensOut ?? null, r.error ?? null, r.strategy ?? null, now, id],
    );
  },

  async dismiss(db: SqlDatabase, id: ID, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE suggestions SET dismissed_at = ?, updated_at = ? WHERE id = ?', [now, now, id]);
  },

  async restore(db: SqlDatabase, id: ID, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE suggestions SET dismissed_at = NULL, updated_at = ? WHERE id = ?', [now, id]);
  },

  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM suggestions WHERE id = ?', [id]);
  },

  /** Removes every dismissed suggestion of a notebook, folder or document. */
  async clearDismissed(db: SqlDatabase, where: { notebookId?: ID; folderId?: ID; documentId?: ID }): Promise<number> {
    const [col, value] = where.notebookId ? ['notebook_id', where.notebookId] : where.folderId ? ['folder_id', where.folderId] : ['document_id', where.documentId ?? ''];
    return (await db.runAsync(`DELETE FROM suggestions WHERE ${col} = ? AND dismissed_at IS NOT NULL`, [value])).changes;
  },

  /** Newest first. Dismissed ones only when asked for. */
  async forNotebook(db: SqlDatabase, notebookId: ID, opts: { includeDismissed?: boolean } = {}): Promise<Suggestion[]> {
    const rows = await db.getAllAsync<Row>(
      `SELECT * FROM suggestions WHERE notebook_id = ? ${opts.includeDismissed ? '' : 'AND dismissed_at IS NULL'} ORDER BY created_at DESC, id DESC`,
      [notebookId],
    );
    return rows.map(map);
  },

  async forFolder(db: SqlDatabase, folderId: ID, opts: { includeDismissed?: boolean } = {}): Promise<Suggestion[]> {
    const rows = await db.getAllAsync<Row>(
      `SELECT * FROM suggestions WHERE folder_id = ? AND notebook_id IS NULL ${opts.includeDismissed ? '' : 'AND dismissed_at IS NULL'}
       ORDER BY created_at DESC, id DESC`,
      [folderId],
    );
    return rows.map(map);
  },

  async forDocument(db: SqlDatabase, documentId: ID, opts: { includeDismissed?: boolean } = {}): Promise<Suggestion[]> {
    const rows = await db.getAllAsync<Row>(
      `SELECT * FROM suggestions WHERE document_id = ? ${opts.includeDismissed ? '' : 'AND dismissed_at IS NULL'} ORDER BY created_at DESC, id DESC`,
      [documentId],
    );
    return rows.map(map);
  },

  /** Live checks made since `since` (for the hourly limit). */
  async liveCountSince(db: SqlDatabase, since: number): Promise<number> {
    const r = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM suggestions WHERE origin = 'live' AND created_at >= ?`, [since]);
    return r?.n ?? 0;
  },

  /** Answers that were streaming when the app closed are marked as interrupted. */
  async recoverInterrupted(db: SqlDatabase, now = Date.now()): Promise<number> {
    return (
      await db.runAsync(
        `UPDATE suggestions SET status = 'error', error = 'Interrupted when the app closed. Ask again.', updated_at = ?
         WHERE status IN ('pending', 'streaming')`,
        [now],
      )
    ).changes;
  },
};
