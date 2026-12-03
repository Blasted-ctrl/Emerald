import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';
import { inList } from './folders';
import type { ItemRef } from './notesLibrary';

export type Tag = { id: ID; name: string; color: string | null; createdAt: number; itemCount: number };

export const TAG_NAME_MAX = 40;

export function normalizeTagName(name: string): string {
  return name.trim().replace(/^#+/, '').replace(/\s+/g, ' ');
}

export function validateTagName(name: string): string | null {
  const n = normalizeTagName(name);
  if (!n) return 'Give the tag a name';
  if (n.length > TAG_NAME_MAX) return `Keep tags under ${TAG_NAME_MAX} characters`;
  return null;
}

const TABLE = { notebook: { table: 'notebook_tags', col: 'notebook_id' }, document: { table: 'document_tags', col: 'document_id' } } as const;

export const tagsRepo = {
  /** All tags with the number of items (not in the trash) carrying each. */
  async list(db: SqlDatabase): Promise<Tag[]> {
    return db.getAllAsync<Tag>(
      `SELECT t.id, t.name, t.color, t.created_at AS createdAt,
              (SELECT COUNT(*) FROM notebook_tags nt JOIN notebooks n ON n.id = nt.notebook_id
                WHERE nt.tag_id = t.id AND n.deleted_at IS NULL AND n.archived_at IS NULL) +
              (SELECT COUNT(*) FROM document_tags dt JOIN documents d ON d.id = dt.document_id
                WHERE dt.tag_id = t.id AND d.deleted_at IS NULL) AS itemCount
       FROM tags t ORDER BY t.name COLLATE NOCASE`,
    );
  },

  /** Creates the tag, or returns the existing one with the same name (case-insensitive). */
  async ensure(db: SqlDatabase, name: string, now = Date.now()): Promise<ID> {
    const problem = validateTagName(name);
    if (problem) throw new Error(problem);
    const clean = normalizeTagName(name);
    const existing = await db.getFirstAsync<{ id: string }>('SELECT id FROM tags WHERE name = ? COLLATE NOCASE', [clean]);
    if (existing) return existing.id;
    const id = createId(now);
    await db.runAsync('INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)', [id, clean, now]);
    return id;
  },

  async rename(db: SqlDatabase, id: ID, name: string): Promise<void> {
    const problem = validateTagName(name);
    if (problem) throw new Error(problem);
    const clean = normalizeTagName(name);
    const clash = await db.getFirstAsync<{ id: string }>('SELECT id FROM tags WHERE name = ? COLLATE NOCASE AND id != ?', [clean, id]);
    if (clash) throw new Error(`A tag called ${clean} already exists`);
    await db.runAsync('UPDATE tags SET name = ? WHERE id = ?', [clean, id]);
  },

  /** Deletes the tag. Items keep everything else; only the label goes. */
  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM tags WHERE id = ?', [id]);
  },

  async tagIdsFor(db: SqlDatabase, item: ItemRef): Promise<ID[]> {
    const t = TABLE[item.kind];
    const rows = await db.getAllAsync<{ tag_id: string }>(`SELECT tag_id FROM ${t.table} WHERE ${t.col} = ?`, [item.id]);
    return rows.map((r) => r.tag_id);
  },

  /** Adds the tag to every item (already tagged items are left alone). */
  async addToItems(db: SqlDatabase, tagId: ID, items: readonly ItemRef[]): Promise<void> {
    await db.transaction(async () => {
      for (const item of items) {
        const t = TABLE[item.kind];
        await db.runAsync(`INSERT OR IGNORE INTO ${t.table} (${t.col}, tag_id) VALUES (?, ?)`, [item.id, tagId]);
      }
    });
  },

  async removeFromItems(db: SqlDatabase, tagId: ID, items: readonly ItemRef[]): Promise<void> {
    await db.transaction(async () => {
      for (const kind of ['notebook', 'document'] as const) {
        const ids = items.filter((i) => i.kind === kind).map((i) => i.id);
        if (!ids.length) continue;
        const t = TABLE[kind];
        await db.runAsync(`DELETE FROM ${t.table} WHERE tag_id = ? AND ${t.col} IN (${inList(ids.length)})`, [tagId, ...ids]);
      }
    });
  },

  /** Replaces an item's tags with exactly `tagIds`. */
  async setForItem(db: SqlDatabase, item: ItemRef, tagIds: readonly ID[]): Promise<void> {
    const t = TABLE[item.kind];
    await db.transaction(async () => {
      await db.runAsync(`DELETE FROM ${t.table} WHERE ${t.col} = ?`, [item.id]);
      for (const tagId of new Set(tagIds)) {
        await db.runAsync(`INSERT INTO ${t.table} (${t.col}, tag_id) VALUES (?, ?)`, [item.id, tagId]);
      }
    });
  },
};
