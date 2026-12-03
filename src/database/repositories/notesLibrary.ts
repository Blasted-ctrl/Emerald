import type { PaperTemplate } from '@/features/ink/types';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase, SqlValue } from '../types';
import { foldersRepo, inList } from './folders';
import { toLikePattern } from './search';

export type ItemKind = 'notebook' | 'document';
export type ItemRef = { kind: ItemKind; id: ID };

export type LibraryView =
  | { type: 'all' }
  | { type: 'recent' }
  | { type: 'favorites' }
  | { type: 'folder'; folderId: ID }
  | { type: 'tag'; tagId: ID }
  | { type: 'trash' };

export type LibrarySort = 'opened' | 'edited' | 'name' | 'created';

export type LibraryQuery = {
  view: LibraryView;
  sort?: LibrarySort;
  /** Filters the view by title, PDF file name or tag name. */
  search?: string;
  kind?: ItemKind;
  /** Restrict to one course (course workspaces). */
  courseId?: ID;
};

export type LibraryItem = {
  kind: ItemKind;
  id: ID;
  title: string;
  folderId: ID | null;
  folderName: string | null;
  folderColor: string | null;
  courseId: ID | null;
  courseName: string | null;
  courseColor: string | null;
  isFavorite: boolean;
  createdAt: number;
  updatedAt: number;
  /** Latest change to the item or anything written in it. */
  editedAt: number;
  lastOpenedAt: number | null;
  deletedAt: number | null;
  pageCount: number;
  tagIds: ID[];
  /** Notebooks: first page, for the thumbnail. */
  paperTemplate: PaperTemplate | null;
  firstPageId: ID | null;
  firstPageTemplate: PaperTemplate | null;
  firstPageUpdatedAt: number | null;
  /** PDFs. */
  filePath: string | null;
  fileName: string | null;
  sizeBytes: number;
  annotatedPages: number;
  firstPageAspect: number | null;
};

type ItemRow = {
  kind: ItemKind;
  id: string;
  title: string;
  folder_id: string | null;
  course_id: string | null;
  is_favorite: number;
  created_at: number;
  updated_at: number;
  edited_at: number;
  last_opened_at: number | null;
  deleted_at: number | null;
  page_count: number | null;
  tag_ids: string | null;
  paper_template: string | null;
  first_page_id: string | null;
  first_page_template: string | null;
  first_page_updated_at: number | null;
  file_path: string | null;
  file_name: string | null;
  size_bytes: number | null;
  annotated_pages: number | null;
  page_sizes: string | null;
  folder_name: string | null;
  folder_color: string | null;
  course_name: string | null;
  course_color: string | null;
};

function firstAspect(json: string | null): number | null {
  if (!json) return null;
  try {
    const sizes = JSON.parse(json) as { width: number; height: number }[];
    const s = Array.isArray(sizes) ? sizes[0] : null;
    return s && s.width > 0 && s.height > 0 ? s.height / s.width : null;
  } catch {
    return null;
  }
}

const mapItem = (r: ItemRow): LibraryItem => ({
  kind: r.kind,
  id: r.id,
  title: r.title,
  folderId: r.folder_id,
  folderName: r.folder_name,
  folderColor: r.folder_color,
  courseId: r.course_id,
  courseName: r.course_name,
  courseColor: r.course_color,
  isFavorite: r.is_favorite === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  editedAt: r.edited_at,
  lastOpenedAt: r.last_opened_at,
  deletedAt: r.deleted_at,
  pageCount: r.page_count ?? 0,
  tagIds: r.tag_ids ? r.tag_ids.split(',') : [],
  paperTemplate: r.paper_template as PaperTemplate | null,
  firstPageId: r.first_page_id,
  firstPageTemplate: r.first_page_template as PaperTemplate | null,
  firstPageUpdatedAt: r.first_page_updated_at,
  filePath: r.file_path,
  fileName: r.file_name,
  sizeBytes: r.size_bytes ?? 0,
  annotatedPages: r.annotated_pages ?? 0,
  firstPageAspect: firstAspect(r.page_sizes),
});

/** Notebooks and PDFs as one relation with the same columns. */
const ITEMS = `
  SELECT 'notebook' AS kind, n.id, n.title, n.folder_id, n.course_id, n.is_favorite, n.created_at, n.updated_at,
         MAX(n.updated_at, COALESCE((SELECT MAX(p.updated_at) FROM notebook_pages p WHERE p.notebook_id = n.id), 0)) AS edited_at,
         n.last_opened_at, n.deleted_at,
         (SELECT COUNT(*) FROM notebook_pages p WHERE p.notebook_id = n.id) AS page_count,
         (SELECT group_concat(tag_id) FROM notebook_tags nt WHERE nt.notebook_id = n.id) AS tag_ids,
         n.paper_template, fp.id AS first_page_id, fp.template AS first_page_template, fp.updated_at AS first_page_updated_at,
         NULL AS file_path, NULL AS file_name, 0 AS size_bytes, 0 AS annotated_pages, NULL AS page_sizes
  FROM notebooks n
  LEFT JOIN notebook_pages fp ON fp.id = (
    SELECT p.id FROM notebook_pages p WHERE p.notebook_id = n.id ORDER BY p.position LIMIT 1)
  WHERE n.archived_at IS NULL
  UNION ALL
  SELECT 'document', d.id, d.title, d.folder_id, d.course_id, d.is_favorite, d.created_at, d.updated_at,
         MAX(d.updated_at, COALESCE((SELECT MAX(a.updated_at) FROM pdf_annotations a WHERE a.document_id = d.id), 0)),
         d.last_opened_at, d.deleted_at, d.page_count,
         (SELECT group_concat(tag_id) FROM document_tags dt WHERE dt.document_id = d.id),
         NULL, NULL, NULL, NULL,
         d.file_path, d.file_name, d.size_bytes,
         (SELECT COUNT(DISTINCT page_index) FROM pdf_annotations a WHERE a.document_id = d.id),
         d.page_sizes
  FROM documents d`;

const ORDER: Record<LibrarySort, string> = {
  opened: 'COALESCE(i.last_opened_at, i.edited_at) DESC',
  edited: 'i.edited_at DESC',
  name: 'i.title COLLATE NOCASE ASC',
  created: 'i.created_at DESC',
};

const RECENT_LIMIT = 60;

function split(items: readonly ItemRef[]) {
  return {
    notebooks: items.filter((i) => i.kind === 'notebook').map((i) => i.id),
    documents: items.filter((i) => i.kind === 'document').map((i) => i.id),
  };
}

/** Runs `sql` (with a `{ids}` placeholder) once per kind that has ids. Returns rows changed. */
async function perKind(
  db: SqlDatabase,
  items: readonly ItemRef[],
  sql: (table: 'notebooks' | 'documents', marks: string) => string,
  params: readonly SqlValue[] = [],
): Promise<number> {
  const { notebooks, documents } = split(items);
  let changed = 0;
  if (notebooks.length) changed += (await db.runAsync(sql('notebooks', inList(notebooks.length)), [...params, ...notebooks])).changes;
  if (documents.length) changed += (await db.runAsync(sql('documents', inList(documents.length)), [...params, ...documents])).changes;
  return changed;
}

export type PurgedDocument = { id: ID; filePath: string };

export type LibraryCounts = { all: number; recent: number; favorites: number; trash: number };

export const notesLibraryRepo = {
  async list(db: SqlDatabase, q: LibraryQuery): Promise<LibraryItem[]> {
    const where: string[] = [];
    const params: SqlValue[] = [];
    const view = q.view;
    if (view.type === 'trash') {
      // Items trashed inside a folder that is itself in the trash are listed under that folder.
      where.push('i.deleted_at IS NOT NULL', '(i.folder_id IS NULL OR f.deleted_at IS NULL)');
    } else {
      where.push('i.deleted_at IS NULL');
    }
    if (view.type === 'recent') where.push('i.last_opened_at IS NOT NULL');
    if (view.type === 'favorites') where.push('i.is_favorite = 1');
    if (view.type === 'folder') {
      where.push('i.folder_id = ?');
      params.push(view.folderId);
    }
    if (view.type === 'tag') {
      where.push(`((i.kind = 'notebook' AND EXISTS (SELECT 1 FROM notebook_tags x WHERE x.notebook_id = i.id AND x.tag_id = ?))
        OR (i.kind = 'document' AND EXISTS (SELECT 1 FROM document_tags x WHERE x.document_id = i.id AND x.tag_id = ?)))`);
      params.push(view.tagId, view.tagId);
    }
    if (q.kind) {
      where.push('i.kind = ?');
      params.push(q.kind);
    }
    if (q.courseId) {
      where.push('i.course_id = ?');
      params.push(q.courseId);
    }
    const search = q.search?.trim();
    if (search) {
      const p = toLikePattern(search);
      where.push(`(i.title LIKE ? ESCAPE '\\' OR i.file_name LIKE ? ESCAPE '\\'
        OR (i.kind = 'notebook' AND EXISTS (SELECT 1 FROM notebook_tags x JOIN tags t ON t.id = x.tag_id WHERE x.notebook_id = i.id AND t.name LIKE ? ESCAPE '\\'))
        OR (i.kind = 'document' AND EXISTS (SELECT 1 FROM document_tags x JOIN tags t ON t.id = x.tag_id WHERE x.document_id = i.id AND t.name LIKE ? ESCAPE '\\')))`);
      params.push(p, p, p, p);
    }
    const order = view.type === 'trash' ? 'i.deleted_at DESC' : view.type === 'recent' ? 'i.last_opened_at DESC' : ORDER[q.sort ?? 'opened'];
    const rows = await db.getAllAsync<ItemRow>(
      `SELECT i.*, f.name AS folder_name, f.color AS folder_color, c.name AS course_name, c.color AS course_color
       FROM (${ITEMS}) i
       LEFT JOIN folders f ON f.id = i.folder_id
       LEFT JOIN courses c ON c.id = i.course_id
       WHERE ${where.join(' AND ')}
       ORDER BY ${order}, i.id
       ${view.type === 'recent' ? `LIMIT ${RECENT_LIMIT}` : ''}`,
      params,
    );
    return rows.map(mapItem);
  },

  async counts(db: SqlDatabase): Promise<LibraryCounts> {
    const row = await db.getFirstAsync<LibraryCounts>(
      `SELECT
         (SELECT COUNT(*) FROM notebooks WHERE deleted_at IS NULL AND archived_at IS NULL) +
         (SELECT COUNT(*) FROM documents WHERE deleted_at IS NULL) AS "all",
         MIN(${RECENT_LIMIT},
           (SELECT COUNT(*) FROM notebooks WHERE deleted_at IS NULL AND archived_at IS NULL AND last_opened_at IS NOT NULL) +
           (SELECT COUNT(*) FROM documents WHERE deleted_at IS NULL AND last_opened_at IS NOT NULL)) AS recent,
         (SELECT COUNT(*) FROM notebooks WHERE deleted_at IS NULL AND archived_at IS NULL AND is_favorite = 1) +
         (SELECT COUNT(*) FROM documents WHERE deleted_at IS NULL AND is_favorite = 1) AS favorites,
         (SELECT COUNT(*) FROM notebooks n LEFT JOIN folders f ON f.id = n.folder_id
           WHERE n.deleted_at IS NOT NULL AND n.archived_at IS NULL AND (f.id IS NULL OR f.deleted_at IS NULL)) +
         (SELECT COUNT(*) FROM documents d LEFT JOIN folders f ON f.id = d.folder_id
           WHERE d.deleted_at IS NOT NULL AND (f.id IS NULL OR f.deleted_at IS NULL)) +
         (SELECT COUNT(*) FROM folders f LEFT JOIN folders p ON p.id = f.parent_id
           WHERE f.deleted_at IS NOT NULL AND (p.id IS NULL OR p.deleted_at IS NULL)) AS trash`,
    );
    return row ?? { all: 0, recent: 0, favorites: 0, trash: 0 };
  },

  async setFavorite(db: SqlDatabase, items: readonly ItemRef[], favorite: boolean): Promise<void> {
    await db.transaction(async () => {
      await perKind(db, items, (t, m) => `UPDATE ${t} SET is_favorite = ? WHERE id IN (${m})`, [favorite ? 1 : 0]);
    });
  },

  /** Files items into a folder (null for no folder). */
  async move(db: SqlDatabase, items: readonly ItemRef[], folderId: ID | null): Promise<void> {
    if (folderId && !(await foldersRepo.isLive(db, folderId))) throw new Error('That folder no longer exists');
    await db.transaction(async () => {
      await perKind(db, items, (t, m) => `UPDATE ${t} SET folder_id = ? WHERE id IN (${m})`, [folderId]);
    });
  },

  async rename(db: SqlDatabase, item: ItemRef, title: string, now = Date.now()): Promise<void> {
    const t = title.trim();
    if (!t) throw new Error('Give it a title');
    if (t.length > 160) throw new Error('Keep the title under 160 characters');
    await perKind(db, [item], (table, m) => `UPDATE ${table} SET title = ?, updated_at = ? WHERE id IN (${m})`, [t, now]);
  },

  /** Moves items to the trash. Nothing is deleted. */
  async trash(db: SqlDatabase, items: readonly ItemRef[], now = Date.now()): Promise<number> {
    let changed = 0;
    await db.transaction(async () => {
      changed = await perKind(db, items, (t, m) => `UPDATE ${t} SET deleted_at = ? WHERE deleted_at IS NULL AND id IN (${m})`, [now]);
    });
    return changed;
  },

  /** Takes items out of the trash, back into their folder, or to no folder if that folder is gone or in the trash. */
  async restore(db: SqlDatabase, items: readonly ItemRef[]): Promise<number> {
    let changed = 0;
    await db.transaction(async () => {
      changed = await perKind(
        db,
        items,
        (t, m) => `UPDATE ${t} SET deleted_at = NULL,
          folder_id = CASE WHEN folder_id IN (SELECT id FROM folders WHERE deleted_at IS NULL) THEN folder_id ELSE NULL END
          WHERE deleted_at IS NOT NULL AND id IN (${m})`,
      );
    });
    return changed;
  },

  /**
   * Permanently deletes items that are in the trash (items not in the trash
   * are ignored). Pages, ink, annotations, bookmarks and tag links go with
   * them. Returns the PDFs whose files the caller must remove from disk.
   */
  async purge(db: SqlDatabase, items: readonly ItemRef[]): Promise<PurgedDocument[]> {
    const { notebooks, documents } = split(items);
    let purged: PurgedDocument[] = [];
    await db.transaction(async () => {
      if (documents.length) {
        purged = await db.getAllAsync<PurgedDocument>(
          `SELECT id, file_path AS filePath FROM documents WHERE deleted_at IS NOT NULL AND id IN (${inList(documents.length)})`,
          documents,
        );
        await db.runAsync(`DELETE FROM documents WHERE deleted_at IS NOT NULL AND id IN (${inList(documents.length)})`, documents);
      }
      if (notebooks.length) {
        await db.runAsync(`DELETE FROM notebooks WHERE deleted_at IS NOT NULL AND id IN (${inList(notebooks.length)})`, notebooks);
      }
    });
    return purged;
  },

  /**
   * Permanently deletes a trashed folder, its subfolders and the trashed items
   * in them. Returns the PDFs whose files the caller must remove.
   */
  async purgeFolder(db: SqlDatabase, folderId: ID): Promise<PurgedDocument[]> {
    let purged: PurgedDocument[] = [];
    await db.transaction(async () => {
      const folder = await db.getFirstAsync<{ deleted_at: number | null }>('SELECT deleted_at FROM folders WHERE id = ?', [folderId]);
      if (!folder || folder.deleted_at == null) throw new Error('Only folders in the trash can be deleted permanently');
      const ids = await foldersRepo.subtreeIds(db, folderId);
      const marks = inList(ids.length);
      purged = await db.getAllAsync<PurgedDocument>(
        `SELECT id, file_path AS filePath FROM documents WHERE deleted_at IS NOT NULL AND folder_id IN (${marks})`,
        ids,
      );
      await db.runAsync(`DELETE FROM documents WHERE deleted_at IS NOT NULL AND folder_id IN (${marks})`, ids);
      await db.runAsync(`DELETE FROM notebooks WHERE deleted_at IS NOT NULL AND folder_id IN (${marks})`, ids);
      // Anything still live in there keeps existing: it moves to the top level (ON DELETE SET NULL).
      await db.runAsync(`UPDATE folders SET parent_id = NULL WHERE deleted_at IS NULL AND parent_id IN (${marks})`, ids);
      await db.runAsync('DELETE FROM folders WHERE id = ?', [folderId]);
    });
    return purged;
  },

  /** Permanently deletes everything in the trash. Returns the PDFs whose files must be removed. */
  async emptyTrash(db: SqlDatabase): Promise<PurgedDocument[]> {
    let purged: PurgedDocument[] = [];
    await db.transaction(async () => {
      purged = await db.getAllAsync<PurgedDocument>('SELECT id, file_path AS filePath FROM documents WHERE deleted_at IS NOT NULL');
      await db.runAsync('DELETE FROM documents WHERE deleted_at IS NOT NULL');
      await db.runAsync('DELETE FROM notebooks WHERE deleted_at IS NOT NULL');
      await db.runAsync(
        'UPDATE folders SET parent_id = NULL WHERE deleted_at IS NULL AND parent_id IN (SELECT id FROM folders WHERE deleted_at IS NOT NULL)',
      );
      await db.runAsync('DELETE FROM folders WHERE deleted_at IS NOT NULL');
    });
    return purged;
  },

  /**
   * Copies a notebook with every page, stroke, text box and tag. The copy
   * sits in the same folder and course and is titled "<title> copy".
   */
  async duplicateNotebook(db: SqlDatabase, notebookId: ID, now = Date.now()): Promise<ID> {
    const src = await db.getFirstAsync<{ title: string }>('SELECT title FROM notebooks WHERE id = ?', [notebookId]);
    if (!src) throw new Error('Notebook not found');
    const newId = createId(now);
    // Same shape as createId: time prefix + 12 random characters, generated in SQL so large notebooks copy in a few statements.
    const prefix = createId(now).slice(0, 9);
    const title = `${src.title} copy`.slice(0, 160);
    await db.transaction(async () => {
      await db.runAsync(
        `INSERT INTO notebooks (id, course_id, title, paper_template, cover_color, created_at, updated_at, last_opened_at, folder_id, is_favorite)
         SELECT ?, course_id, ?, paper_template, cover_color, ?, ?, NULL, folder_id, 0 FROM notebooks WHERE id = ?`,
        [newId, title, now, now, notebookId],
      );
      const pages = await db.getAllAsync<{ id: string }>('SELECT id FROM notebook_pages WHERE notebook_id = ? ORDER BY position', [notebookId]);
      for (const p of pages) {
        const pageId = createId(now);
        await db.runAsync(
          `INSERT INTO notebook_pages (id, notebook_id, position, template, width, height, created_at, updated_at)
           SELECT ?, ?, position, template, width, height, ?, ? FROM notebook_pages WHERE id = ?`,
          [pageId, newId, now, now, p.id],
        );
        await db.runAsync(
          `INSERT INTO strokes (id, page_id, tool, color, width, opacity, points, min_x, min_y, max_x, max_y, z, created_at)
           SELECT ? || lower(hex(randomblob(6))), ?, tool, color, width, opacity, points, min_x, min_y, max_x, max_y, z, created_at
           FROM strokes WHERE page_id = ?`,
          [prefix, pageId, p.id],
        );
        await db.runAsync(
          `INSERT INTO page_elements (id, page_id, kind, data, z, created_at, updated_at)
           SELECT ? || lower(hex(randomblob(6))), ?, kind, data, z, ?, ? FROM page_elements WHERE page_id = ?`,
          [prefix, pageId, now, now, p.id],
        );
        await db.runAsync(
          `INSERT INTO page_images (id, page_id, file_path, x, y, width, height, rotation, z, created_at, updated_at)
           SELECT ? || lower(hex(randomblob(6))), ?, file_path, x, y, width, height, rotation, z, ?, ? FROM page_images WHERE page_id = ?`,
          [prefix, pageId, now, now, p.id],
        );
      }
      await db.runAsync('INSERT INTO notebook_tags (notebook_id, tag_id) SELECT ?, tag_id FROM notebook_tags WHERE notebook_id = ?', [
        newId,
        notebookId,
      ]);
    });
    return newId;
  },
};
