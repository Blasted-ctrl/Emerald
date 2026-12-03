import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

export type Folder = {
  id: ID;
  parentId: ID | null;
  name: string;
  color: string | null;
  position: number;
  createdAt: number;
  updatedAt: number;
  /** Notebooks and PDFs directly in this folder (not in the trash). */
  itemCount: number;
  /** Items in this folder and all of its subfolders (not in the trash). */
  totalCount: number;
};

export type FolderNode = Folder & { depth: number; children: FolderNode[] };

export type FolderCrumb = { id: ID; name: string; color: string | null };

export type TrashedFolder = {
  id: ID;
  name: string;
  color: string | null;
  deletedAt: number;
  /** Items trashed together with the folder, subfolders included. */
  itemCount: number;
  folderCount: number;
};

type FolderRow = {
  id: string;
  parent_id: string | null;
  name: string;
  color: string | null;
  position: number;
  created_at: number;
  updated_at: number;
  item_count: number;
  total_count: number;
};

export const FOLDER_NAME_MAX = 80;

export function validateFolderName(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Give the folder a name';
  if (n.length > FOLDER_NAME_MAX) return `Keep the name under ${FOLDER_NAME_MAX} characters`;
  return null;
}

/** Live items with a folder, notebooks and PDFs together. */
const LIVE_ITEMS = `
  SELECT folder_id FROM notebooks WHERE deleted_at IS NULL AND archived_at IS NULL AND folder_id IS NOT NULL
  UNION ALL
  SELECT folder_id FROM documents WHERE deleted_at IS NULL AND folder_id IS NOT NULL`;

/** `?1` = root folder id. Yields the root and every descendant, trashed or not. */
const SUBTREE = `
  WITH RECURSIVE subtree(id) AS (
    SELECT id FROM folders WHERE id = ?1
    UNION
    SELECT f.id FROM folders f JOIN subtree s ON f.parent_id = s.id
  )`;

/** Placeholders for an IN (...) list. */
export const inList = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/** Builds the nested tree from a flat list, siblings in their stored order. */
export function buildFolderTree(folders: readonly Folder[]): FolderNode[] {
  const byParent = new Map<string | null, Folder[]>();
  const ids = new Set(folders.map((f) => f.id));
  for (const f of folders) {
    const key = f.parentId && ids.has(f.parentId) ? f.parentId : null;
    const list = byParent.get(key) ?? [];
    list.push(f);
    byParent.set(key, list);
  }
  const build = (parent: string | null, depth: number): FolderNode[] =>
    (byParent.get(parent) ?? [])
      .slice()
      .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
      .map((f) => ({ ...f, depth, children: build(f.id, depth + 1) }));
  return build(null, 0);
}

/** The folder and every descendant, from an in-memory list (the database check is in foldersRepo.move). */
export function subtreeOf(folders: readonly Pick<Folder, 'id' | 'parentId'>[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) {
    for (const f of folders) if (f.parentId === out[i] && !out.includes(f.id)) out.push(f.id);
  }
  return out;
}

/** Root-to-folder chain from an in-memory list. Empty when the folder is not in the list. */
export function pathOf<F extends Pick<Folder, 'id' | 'parentId'>>(folders: readonly F[], id: string): F[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out: F[] = [];
  let cur = byId.get(id);
  while (cur && out.length < 64 && !out.includes(cur)) {
    out.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return out;
}

/** Depth-first list of the tree, skipping the children of collapsed folders. */
export function flattenFolderTree(nodes: readonly FolderNode[], collapsed: ReadonlySet<string> = new Set()): FolderNode[] {
  const out: FolderNode[] = [];
  const walk = (list: readonly FolderNode[]) => {
    for (const n of list) {
      out.push(n);
      if (!collapsed.has(n.id)) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

export const foldersRepo = {
  /** Every folder that is not in the trash, with direct and recursive item counts. */
  async list(db: SqlDatabase): Promise<Folder[]> {
    const rows = await db.getAllAsync<FolderRow>(
      `WITH RECURSIVE tree(root, id) AS (
         SELECT id, id FROM folders WHERE deleted_at IS NULL
         UNION ALL
         SELECT t.root, f.id FROM folders f JOIN tree t ON f.parent_id = t.id WHERE f.deleted_at IS NULL
       ),
       items(folder_id) AS (${LIVE_ITEMS}),
       direct AS (SELECT folder_id, COUNT(*) AS n FROM items GROUP BY folder_id),
       totals AS (
         SELECT t.root AS id, COALESCE(SUM(d.n), 0) AS n
         FROM tree t LEFT JOIN direct d ON d.folder_id = t.id GROUP BY t.root
       )
       SELECT f.*, COALESCE(d.n, 0) AS item_count, COALESCE(t.n, 0) AS total_count
       FROM folders f
       LEFT JOIN direct d ON d.folder_id = f.id
       LEFT JOIN totals t ON t.id = f.id
       WHERE f.deleted_at IS NULL
       ORDER BY f.position, f.name COLLATE NOCASE`,
    );
    return rows.map((r) => ({
      id: r.id,
      parentId: r.parent_id,
      name: r.name,
      color: r.color,
      position: r.position,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      itemCount: r.item_count,
      totalCount: r.total_count,
    }));
  },

  async get(db: SqlDatabase, id: ID): Promise<Folder | null> {
    return (await foldersRepo.list(db)).find((f) => f.id === id) ?? null;
  },

  /** True when the folder exists and is not in the trash. */
  async isLive(db: SqlDatabase, id: ID): Promise<boolean> {
    const r = await db.getFirstAsync<{ id: string }>('SELECT id FROM folders WHERE id = ? AND deleted_at IS NULL', [id]);
    return !!r;
  },

  async create(db: SqlDatabase, input: { name: string; parentId: ID | null; color: string | null }, now = Date.now()): Promise<ID> {
    const problem = validateFolderName(input.name);
    if (problem) throw new Error(problem);
    if (input.parentId && !(await foldersRepo.isLive(db, input.parentId))) throw new Error('The parent folder no longer exists');
    const id = createId(now);
    const max = await db.getFirstAsync<{ m: number | null }>(
      'SELECT MAX(position) AS m FROM folders WHERE parent_id IS ? AND deleted_at IS NULL',
      [input.parentId],
    );
    await db.runAsync(
      'INSERT INTO folders (id, parent_id, name, color, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, input.parentId, input.name.trim(), input.color, (max?.m ?? -1) + 1, now, now],
    );
    return id;
  },

  async rename(db: SqlDatabase, id: ID, name: string, now = Date.now()): Promise<void> {
    const problem = validateFolderName(name);
    if (problem) throw new Error(problem);
    await db.runAsync('UPDATE folders SET name = ?, updated_at = ? WHERE id = ?', [name.trim(), now, id]);
  },

  async setColor(db: SqlDatabase, id: ID, color: string | null, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE folders SET color = ?, updated_at = ? WHERE id = ?', [color, now, id]);
  },

  /** The folder and all of its descendants (any state). */
  async subtreeIds(db: SqlDatabase, id: ID): Promise<ID[]> {
    const rows = await db.getAllAsync<{ id: string }>(`${SUBTREE} SELECT id FROM subtree`, [id]);
    return rows.map((r) => r.id);
  },

  /** Ancestors from the root down to and including the folder. Empty when it does not exist. */
  async path(db: SqlDatabase, id: ID): Promise<FolderCrumb[]> {
    const rows = await db.getAllAsync<{ id: string; name: string; color: string | null; depth: number }>(
      `WITH RECURSIVE up(id, parent_id, name, color, depth) AS (
         SELECT id, parent_id, name, color, 0 FROM folders WHERE id = ?
         UNION ALL
         SELECT f.id, f.parent_id, f.name, f.color, up.depth + 1 FROM folders f JOIN up ON f.id = up.parent_id
         WHERE up.depth < 64
       )
       SELECT id, name, color, depth FROM up ORDER BY depth DESC`,
      [id],
    );
    return rows.map((r) => ({ id: r.id, name: r.name, color: r.color }));
  },

  /**
   * Moves a folder under `parentId` (null for the top level). Refuses to put
   * a folder inside itself or one of its own subfolders.
   */
  async move(db: SqlDatabase, id: ID, parentId: ID | null, now = Date.now()): Promise<void> {
    if (parentId === id) throw new Error('A folder cannot go inside itself');
    if (parentId) {
      if (!(await foldersRepo.isLive(db, parentId))) throw new Error('That folder no longer exists');
      const subtree = await foldersRepo.subtreeIds(db, id);
      if (subtree.includes(parentId)) throw new Error('A folder cannot go inside one of its own subfolders');
    }
    const max = await db.getFirstAsync<{ m: number | null }>(
      'SELECT MAX(position) AS m FROM folders WHERE parent_id IS ? AND deleted_at IS NULL AND id != ?',
      [parentId, id],
    );
    await db.runAsync('UPDATE folders SET parent_id = ?, position = ?, updated_at = ? WHERE id = ?', [
      parentId,
      (max?.m ?? -1) + 1,
      now,
      id,
    ]);
  },

  /**
   * Moves the folder, its subfolders and everything in them to the trash, in
   * one transaction. Nothing is deleted. Returns what was moved.
   */
  async trash(db: SqlDatabase, id: ID, now = Date.now()): Promise<{ folders: number; items: number }> {
    let folders = 0;
    let items = 0;
    await db.transaction(async () => {
      const ids = (
        await db.getAllAsync<{ id: string }>(
          `WITH RECURSIVE live(id) AS (
             SELECT id FROM folders WHERE id = ? AND deleted_at IS NULL
             UNION
             SELECT f.id FROM folders f JOIN live l ON f.parent_id = l.id WHERE f.deleted_at IS NULL
           ) SELECT id FROM live`,
          [id],
        )
      ).map((r) => r.id);
      if (!ids.length) return;
      const marks = inList(ids.length);
      folders = (await db.runAsync(`UPDATE folders SET deleted_at = ? WHERE id IN (${marks})`, [now, ...ids])).changes;
      items += (
        await db.runAsync(`UPDATE notebooks SET deleted_at = ? WHERE deleted_at IS NULL AND folder_id IN (${marks})`, [now, ...ids])
      ).changes;
      items += (
        await db.runAsync(`UPDATE documents SET deleted_at = ? WHERE deleted_at IS NULL AND folder_id IN (${marks})`, [now, ...ids])
      ).changes;
    });
    return { folders, items };
  },

  /** Trashed folders whose parent is not itself in the trash (the ones the user deleted). */
  async listTrashed(db: SqlDatabase): Promise<TrashedFolder[]> {
    const rows = await db.getAllAsync<{ id: string; name: string; color: string | null; deleted_at: number }>(
      `SELECT f.id, f.name, f.color, f.deleted_at FROM folders f
       LEFT JOIN folders p ON p.id = f.parent_id
       WHERE f.deleted_at IS NOT NULL AND (p.id IS NULL OR p.deleted_at IS NULL)
       ORDER BY f.deleted_at DESC`,
    );
    const out: TrashedFolder[] = [];
    for (const r of rows) {
      const ids = await foldersRepo.subtreeIds(db, r.id);
      const marks = inList(ids.length);
      const counts = await db.getFirstAsync<{ items: number }>(
        `SELECT
           (SELECT COUNT(*) FROM notebooks WHERE deleted_at IS NOT NULL AND folder_id IN (${marks})) +
           (SELECT COUNT(*) FROM documents WHERE deleted_at IS NOT NULL AND folder_id IN (${marks})) AS items`,
        [...ids, ...ids],
      );
      out.push({ id: r.id, name: r.name, color: r.color, deletedAt: r.deleted_at, itemCount: counts?.items ?? 0, folderCount: ids.length });
    }
    return out;
  },

  /**
   * Brings a trashed folder back with the subfolders and items that were
   * trashed together with it. If its parent is gone or in the trash, it is
   * restored at the top level.
   */
  async restore(db: SqlDatabase, id: ID, now = Date.now()): Promise<void> {
    await db.transaction(async () => {
      const folder = await db.getFirstAsync<{ parent_id: string | null; deleted_at: number | null }>(
        'SELECT parent_id, deleted_at FROM folders WHERE id = ?',
        [id],
      );
      if (!folder || folder.deleted_at == null) return;
      const stamp = folder.deleted_at;
      const ids = (
        await db.getAllAsync<{ id: string }>(
          `WITH RECURSIVE batch(id) AS (
             SELECT id FROM folders WHERE id = ?
             UNION
             SELECT f.id FROM folders f JOIN batch b ON f.parent_id = b.id WHERE f.deleted_at = ?
           ) SELECT id FROM batch`,
          [id, stamp],
        )
      ).map((r) => r.id);
      const marks = inList(ids.length);
      await db.runAsync(`UPDATE folders SET deleted_at = NULL, updated_at = ? WHERE id IN (${marks})`, [now, ...ids]);
      await db.runAsync(`UPDATE notebooks SET deleted_at = NULL WHERE deleted_at = ? AND folder_id IN (${marks})`, [stamp, ...ids]);
      await db.runAsync(`UPDATE documents SET deleted_at = NULL WHERE deleted_at = ? AND folder_id IN (${marks})`, [stamp, ...ids]);
      if (folder.parent_id && !(await foldersRepo.isLive(db, folder.parent_id))) {
        const max = await db.getFirstAsync<{ m: number | null }>(
          'SELECT MAX(position) AS m FROM folders WHERE parent_id IS NULL AND deleted_at IS NULL AND id != ?',
          [id],
        );
        await db.runAsync('UPDATE folders SET parent_id = NULL, position = ? WHERE id = ?', [(max?.m ?? -1) + 1, id]);
      }
    });
  },
};
