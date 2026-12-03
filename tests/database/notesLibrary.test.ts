/**
 * @jest-environment node
 */
import { getSchemaVersion, LATEST_SCHEMA_VERSION, migrate, MIGRATIONS } from '@/database/migrations';
import { documentsRepo, type NewDocument } from '@/database/repositories/documents';
import { buildFolderTree, flattenFolderTree, foldersRepo } from '@/database/repositories/folders';
import { libraryRepo } from '@/database/repositories/library';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { notesLibraryRepo, type ItemRef } from '@/database/repositories/notesLibrary';
import { searchAll } from '@/database/repositories/search';
import { tagsRepo } from '@/database/repositories/tags';
import { inkRepo } from '@/database/repositories/ink';
import { computeBBox } from '@/features/ink/geometry';
import type { InkStroke } from '@/features/ink/types';

import { createTestDb, NodeSqlDatabase } from '../helpers/nodeDb';

const doc = (over: Partial<NewDocument> = {}): NewDocument => ({
  title: 'Slides',
  fileName: 'slides.pdf',
  filePath: 'documents/x.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 1000,
  pageSizes: [{ width: 600, height: 800 }],
  courseId: null,
  ...over,
});

const nb = (db: NodeSqlDatabase, title: string) => notebooksRepo.create(db, { title, courseId: null, paperTemplate: 'lined' });
const ref = (kind: ItemRef['kind'], id: string): ItemRef => ({ kind, id });
const titles = (items: { title: string }[]) => items.map((i) => i.title).sort();

function stroke(id: string): InkStroke {
  const points = [10, 10, 0.5, 60, 60, 0.9, 110, 10, 0.4];
  return { id, tool: 'pen', color: '#1B1F24', width: 3, opacity: 1, points, bbox: computeBBox(points), z: 0, createdAt: 1 };
}

describe('migration 005', () => {
  it('applies on a v4 database with data and keeps everything', async () => {
    const db = new NodeSqlDatabase();
    await migrate(db, MIGRATIONS.filter((m) => m.version <= 4));
    expect(await getSchemaVersion(db)).toBe(4);
    await db.runAsync(
      `INSERT INTO notebooks (id, title, paper_template, created_at, updated_at, last_opened_at) VALUES ('n1', 'Old notes', 'grid', 1, 2, 3)`,
    );
    await db.runAsync(
      `INSERT INTO notebook_pages (id, notebook_id, position, template, width, height, created_at, updated_at) VALUES ('p1', 'n1', 0, 'grid', 1000, 1414, 1, 1)`,
    );
    await db.runAsync(
      `INSERT INTO documents (id, title, file_name, file_path, mime_type, size_bytes, page_count, created_at, updated_at)
       VALUES ('d1', 'Old PDF', 'old.pdf', 'documents/d1.pdf', 'application/pdf', 10, 2, 1, 1)`,
    );

    await migrate(db);
    expect(await getSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION);
    const n = await db.getFirstAsync<{ folder_id: null; is_favorite: number; deleted_at: null }>(
      'SELECT folder_id, is_favorite, deleted_at FROM notebooks WHERE id = ?',
      ['n1'],
    );
    expect(n).toEqual({ folder_id: null, is_favorite: 0, deleted_at: null });
    const d = await documentsRepo.get(db, 'd1');
    expect(d).toMatchObject({ title: 'Old PDF', contentHash: null, deletedAt: null, folderId: null });
    const items = await notesLibraryRepo.list(db, { view: { type: 'all' } });
    expect(titles(items)).toEqual(['Old PDF', 'Old notes']);
    expect(items.find((i) => i.kind === 'notebook')).toMatchObject({ firstPageId: 'p1', firstPageTemplate: 'grid', pageCount: 1 });
    for (const t of ['folders', 'tags', 'notebook_tags', 'document_tags']) {
      expect(await db.getFirstAsync("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [t])).not.toBeNull();
    }
    const fk = await db.getAllAsync('PRAGMA foreign_key_check');
    expect(fk).toEqual([]);
  });
});

describe('folders', () => {
  it('nests folders, builds the tree and the breadcrumb', async () => {
    const db = await createTestDb();
    const a = await foldersRepo.create(db, { name: ' Physics ', parentId: null, color: '#3B82F6' });
    const b = await foldersRepo.create(db, { name: 'Mechanics', parentId: a, color: null });
    const c = await foldersRepo.create(db, { name: 'Lab', parentId: b, color: null });
    await expect(foldersRepo.create(db, { name: '  ', parentId: null, color: null })).rejects.toThrow(/name/);

    const tree = buildFolderTree(await foldersRepo.list(db));
    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({ name: 'Physics', depth: 0 });
    expect(tree[0]!.children[0]!.children[0]).toMatchObject({ id: c, depth: 2 });
    expect(flattenFolderTree(tree, new Set([b])).map((f) => f.id)).toEqual([a, b]);

    expect((await foldersRepo.path(db, c)).map((p) => p.name)).toEqual(['Physics', 'Mechanics', 'Lab']);
    await foldersRepo.rename(db, b, 'Dynamics');
    await foldersRepo.setColor(db, b, '#F43F5E');
    expect(await foldersRepo.get(db, b)).toMatchObject({ name: 'Dynamics', color: '#F43F5E' });
  });

  it('refuses to move a folder into itself or its own subfolder', async () => {
    const db = await createTestDb();
    const a = await foldersRepo.create(db, { name: 'A', parentId: null, color: null });
    const b = await foldersRepo.create(db, { name: 'B', parentId: a, color: null });
    const c = await foldersRepo.create(db, { name: 'C', parentId: b, color: null });
    const other = await foldersRepo.create(db, { name: 'Other', parentId: null, color: null });

    await expect(foldersRepo.move(db, a, a)).rejects.toThrow(/itself/);
    await expect(foldersRepo.move(db, a, c)).rejects.toThrow(/subfolders/);
    await expect(foldersRepo.move(db, a, b)).rejects.toThrow(/subfolders/);
    await foldersRepo.move(db, c, other);
    expect((await foldersRepo.path(db, c)).map((p) => p.name)).toEqual(['Other', 'C']);
    await foldersRepo.move(db, b, null);
    expect((await foldersRepo.get(db, b))?.parentId).toBeNull();
    // Now a can go under b (they are no longer related).
    await foldersRepo.move(db, a, b);
    expect((await foldersRepo.path(db, a)).map((p) => p.name)).toEqual(['B', 'A']);
  });

  it('counts items directly and recursively, excluding the trash', async () => {
    const db = await createTestDb();
    const a = await foldersRepo.create(db, { name: 'A', parentId: null, color: null });
    const b = await foldersRepo.create(db, { name: 'B', parentId: a, color: null });
    const n1 = await nb(db, 'one');
    const n2 = await nb(db, 'two');
    const d1 = await documentsRepo.create(db, doc());
    await notesLibraryRepo.move(db, [ref('notebook', n1)], a);
    await notesLibraryRepo.move(db, [ref('notebook', n2), ref('document', d1)], b);

    let folders = await foldersRepo.list(db);
    expect(folders.find((f) => f.id === a)).toMatchObject({ itemCount: 1, totalCount: 3 });
    expect(folders.find((f) => f.id === b)).toMatchObject({ itemCount: 2, totalCount: 2 });

    await notesLibraryRepo.trash(db, [ref('document', d1)]);
    folders = await foldersRepo.list(db);
    expect(folders.find((f) => f.id === a)).toMatchObject({ itemCount: 1, totalCount: 2 });
    expect(folders.find((f) => f.id === b)).toMatchObject({ itemCount: 1, totalCount: 1 });

    await expect(notesLibraryRepo.move(db, [ref('notebook', n1)], 'missing')).rejects.toThrow(/no longer exists/);
  });
});

describe('trash', () => {
  it('trashes, restores to the original folder and hides trashed items from every list', async () => {
    const db = await createTestDb();
    const f = await foldersRepo.create(db, { name: 'F', parentId: null, color: null });
    const n1 = await nb(db, 'keep');
    const n2 = await nb(db, 'bin');
    const d1 = await documentsRepo.create(db, doc({ title: 'bin pdf' }));
    await notesLibraryRepo.move(db, [ref('notebook', n2), ref('document', d1)], f);
    await notebooksRepo.markOpened(db, n2);
    await documentsRepo.markOpened(db, d1, 0);

    expect(await notesLibraryRepo.trash(db, [ref('notebook', n2), ref('document', d1)], 500)).toBe(2);
    expect(titles(await notesLibraryRepo.list(db, { view: { type: 'all' } }))).toEqual(['keep']);
    expect(titles(await notesLibraryRepo.list(db, { view: { type: 'trash' } }))).toEqual(['bin', 'bin pdf']);
    expect((await notebooksRepo.list(db)).map((n) => n.id)).toEqual([n1]);
    expect(await documentsRepo.list(db)).toEqual([]);
    expect((await libraryRepo.recentlyOpened(db)).map((r) => r.id)).not.toContain(n2);
    expect(await libraryRepo.counts(db)).toMatchObject({ notebooks: 1, documents: 0 });
    expect(await notesLibraryRepo.counts(db)).toMatchObject({ all: 1, trash: 2 });

    await notesLibraryRepo.restore(db, [ref('notebook', n2)]);
    const restored = (await notesLibraryRepo.list(db, { view: { type: 'folder', folderId: f } })).map((i) => i.id);
    expect(restored).toEqual([n2]);
  });

  it('restores to no folder when the folder is gone', async () => {
    const db = await createTestDb();
    const f = await foldersRepo.create(db, { name: 'F', parentId: null, color: null });
    const n1 = await nb(db, 'note');
    await notesLibraryRepo.move(db, [ref('notebook', n1)], f);
    await notesLibraryRepo.trash(db, [ref('notebook', n1)], 100);
    await foldersRepo.trash(db, f, 200);
    // Its folder is in the trash: the item comes back at the top level.
    await notesLibraryRepo.restore(db, [ref('notebook', n1)]);
    expect(await notebooksRepo.get(db, n1)).toMatchObject({ folderId: null, deletedAt: null });
    // Purging the folder later does not touch it.
    await notesLibraryRepo.purgeFolder(db, f);
    expect(await notebooksRepo.get(db, n1)).not.toBeNull();
    expect(await foldersRepo.path(db, f)).toEqual([]);
  });

  it('purging a trashed folder deletes the items trashed with it, nothing live', async () => {
    const db = await createTestDb();
    const g = await foldersRepo.create(db, { name: 'G', parentId: null, color: null });
    const sub = await foldersRepo.create(db, { name: 'Sub', parentId: g, color: null });
    const inside = await nb(db, 'inside');
    const pdf = await documentsRepo.create(db, doc({ filePath: 'documents/in.pdf' }));
    const outside = await nb(db, 'outside');
    await notesLibraryRepo.move(db, [ref('notebook', inside), ref('document', pdf)], sub);
    await foldersRepo.trash(db, g);
    await expect(notesLibraryRepo.purgeFolder(db, outside)).rejects.toThrow();
    expect(await notesLibraryRepo.purgeFolder(db, g)).toEqual([{ id: pdf, filePath: 'documents/in.pdf' }]);
    expect(await notebooksRepo.get(db, inside)).toBeNull();
    expect(await notebooksRepo.get(db, outside)).not.toBeNull();
    expect(await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM folders')).toEqual({ n: 0 });
  });

  it('trashing a folder trashes its subfolders and items, and restoring brings that set back', async () => {
    const db = await createTestDb();
    const a = await foldersRepo.create(db, { name: 'A', parentId: null, color: null });
    const b = await foldersRepo.create(db, { name: 'B', parentId: a, color: null });
    const n1 = await nb(db, 'in a');
    const n2 = await nb(db, 'in b');
    const d1 = await documentsRepo.create(db, doc({ title: 'pdf in b' }));
    await notesLibraryRepo.move(db, [ref('notebook', n1)], a);
    await notesLibraryRepo.move(db, [ref('notebook', n2), ref('document', d1)], b);

    expect(await foldersRepo.trash(db, a, 1000)).toEqual({ folders: 2, items: 3 });
    expect(await foldersRepo.list(db)).toEqual([]);
    expect(await notesLibraryRepo.list(db, { view: { type: 'all' } })).toEqual([]);
    // Items inside a trashed folder are listed under the folder, not one by one.
    expect(await notesLibraryRepo.list(db, { view: { type: 'trash' } })).toEqual([]);
    expect(await foldersRepo.listTrashed(db)).toEqual([expect.objectContaining({ id: a, itemCount: 3, folderCount: 2 })]);
    expect((await notesLibraryRepo.counts(db)).trash).toBe(1);
    // Nothing was deleted.
    expect(await notebooksRepo.get(db, n2)).not.toBeNull();

    await foldersRepo.restore(db, a);
    expect((await foldersRepo.list(db)).map((f) => f.id).sort()).toEqual([a, b].sort());
    expect(titles(await notesLibraryRepo.list(db, { view: { type: 'all' } }))).toEqual(['in a', 'in b', 'pdf in b']);
    expect((await foldersRepo.list(db)).find((f) => f.id === a)?.totalCount).toBe(3);
  });

  it('purges only trashed items and reports the PDF files to remove', async () => {
    const db = await createTestDb();
    const n1 = await nb(db, 'live');
    const n2 = await nb(db, 'gone');
    const pages = await notebooksRepo.listPages(db, n2);
    await inkRepo.addStrokes(db, { kind: 'notebook', pageId: pages[0]!.id }, [stroke('s1')]);
    const d1 = await documentsRepo.create(db, doc({ filePath: 'documents/d1.pdf' }));
    const tag = await tagsRepo.ensure(db, 'exam');
    await tagsRepo.addToItems(db, tag, [ref('notebook', n2), ref('document', d1)]);

    await notesLibraryRepo.trash(db, [ref('notebook', n2), ref('document', d1)]);
    const purged = await notesLibraryRepo.purge(db, [ref('notebook', n1), ref('notebook', n2), ref('document', d1)]);
    expect(purged).toEqual([{ id: d1, filePath: 'documents/d1.pdf' }]);
    expect(await notebooksRepo.get(db, n1)).not.toBeNull(); // not in the trash, untouched
    expect(await notebooksRepo.get(db, n2)).toBeNull();
    expect(await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM strokes')).toEqual({ n: 0 });
    expect(await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM notebook_tags')).toEqual({ n: 0 });
    expect(await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM document_tags')).toEqual({ n: 0 });
    expect((await tagsRepo.list(db))[0]).toMatchObject({ name: 'exam', itemCount: 0 });
  });

  it('empties the trash, folders included', async () => {
    const db = await createTestDb();
    const a = await foldersRepo.create(db, { name: 'A', parentId: null, color: null });
    const d1 = await documentsRepo.create(db, doc({ filePath: 'documents/a.pdf' }));
    const d2 = await documentsRepo.create(db, doc({ filePath: 'documents/b.pdf' }));
    const keep = await nb(db, 'keep');
    await notesLibraryRepo.move(db, [ref('document', d1)], a);
    await foldersRepo.trash(db, a);
    await notesLibraryRepo.trash(db, [ref('document', d2)]);
    const purged = await notesLibraryRepo.emptyTrash(db);
    expect(purged.map((p) => p.filePath).sort()).toEqual(['documents/a.pdf', 'documents/b.pdf']);
    expect(await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM folders')).toEqual({ n: 0 });
    expect((await notesLibraryRepo.list(db, { view: { type: 'all' } })).map((i) => i.id)).toEqual([keep]);
    expect(await notesLibraryRepo.counts(db)).toMatchObject({ trash: 0 });
    await expect(notesLibraryRepo.purgeFolder(db, a)).rejects.toThrow();
  });
});

describe('library views', () => {
  it('filters by favourites, recent, tag, kind and search, and sorts', async () => {
    const db = await createTestDb();
    const n1 = await notebooksRepo.create(db, { title: 'Bravo', courseId: null, paperTemplate: 'lined' }, 100);
    const n2 = await notebooksRepo.create(db, { title: 'alpha', courseId: null, paperTemplate: 'lined' }, 200);
    const d1 = await documentsRepo.create(db, doc({ title: 'Charlie', fileName: 'week3-slides.pdf' }), 300);
    await db.runAsync('UPDATE notebooks SET last_opened_at = NULL');
    await notebooksRepo.markOpened(db, n1, 900);
    await notesLibraryRepo.setFavorite(db, [ref('notebook', n2), ref('document', d1)], true);
    const tag = await tagsRepo.ensure(db, '#Midterm');
    expect(await tagsRepo.ensure(db, 'midterm')).toBe(tag);
    await tagsRepo.addToItems(db, tag, [ref('notebook', n1)]);

    const all = (sort: 'opened' | 'edited' | 'name' | 'created') =>
      notesLibraryRepo.list(db, { view: { type: 'all' }, sort }).then((r) => r.map((i) => i.title));
    expect(await all('name')).toEqual(['alpha', 'Bravo', 'Charlie']);
    expect(await all('created')).toEqual(['Charlie', 'alpha', 'Bravo']);
    expect((await all('opened'))[0]).toBe('Bravo');

    expect(titles(await notesLibraryRepo.list(db, { view: { type: 'favorites' } }))).toEqual(['Charlie', 'alpha']);
    expect((await notesLibraryRepo.list(db, { view: { type: 'recent' } })).map((i) => i.id)).toEqual([n1]);
    expect((await notesLibraryRepo.list(db, { view: { type: 'tag', tagId: tag } })).map((i) => i.id)).toEqual([n1]);
    expect((await notesLibraryRepo.list(db, { view: { type: 'all' }, kind: 'document' })).map((i) => i.id)).toEqual([d1]);
    expect((await notesLibraryRepo.list(db, { view: { type: 'all' }, search: 'week3' })).map((i) => i.id)).toEqual([d1]);
    expect((await notesLibraryRepo.list(db, { view: { type: 'all' }, search: 'midterm' })).map((i) => i.id)).toEqual([n1]);
    expect((await notesLibraryRepo.list(db, { view: { type: 'favorites' }, search: 'alp' })).map((i) => i.id)).toEqual([n2]);
    expect(await notesLibraryRepo.counts(db)).toEqual({ all: 3, recent: 1, favorites: 2, trash: 0 });

    await notesLibraryRepo.rename(db, ref('document', d1), ' Delta ');
    expect((await documentsRepo.get(db, d1))?.title).toBe('Delta');
    await expect(notesLibraryRepo.rename(db, ref('notebook', n1), '  ')).rejects.toThrow();
  });

  it('duplicates a notebook with its pages, ink, text and tags', async () => {
    const db = await createTestDb();
    const f = await foldersRepo.create(db, { name: 'F', parentId: null, color: null });
    const id = await nb(db, 'Lecture 4');
    await notesLibraryRepo.move(db, [ref('notebook', id)], f);
    const second = await notebooksRepo.addPage(db, id, 'grid');
    const [first] = await notebooksRepo.listPages(db, id);
    await inkRepo.addStrokes(db, { kind: 'notebook', pageId: first!.id }, [stroke('a')]);
    await inkRepo.addStrokes(db, { kind: 'notebook', pageId: second }, [stroke('b')]);
    await inkRepo.addStrokes(db, { kind: 'notebook', pageId: second }, [stroke('c')]);
    const tag = await tagsRepo.ensure(db, 'review');
    await tagsRepo.addToItems(db, tag, [ref('notebook', id)]);

    const copy = await notesLibraryRepo.duplicateNotebook(db, id);
    expect(await notebooksRepo.get(db, copy)).toMatchObject({ title: 'Lecture 4 copy', pageCount: 2, folderId: f });
    const pages = await notebooksRepo.listPages(db, copy);
    expect(pages.map((p) => p.template)).toEqual(['lined', 'grid']);
    expect((await inkRepo.load(db, { kind: 'notebook', pageId: pages[1]!.id })).strokes).toHaveLength(2);
    expect(await notebooksRepo.strokeCount(db, copy)).toBe(3);
    expect(await notebooksRepo.strokeCount(db, id)).toBe(3);
    expect(await tagsRepo.tagIdsFor(db, ref('notebook', copy))).toEqual([tag]);
  });
});

describe('tags', () => {
  it('creates, renames, assigns, replaces and deletes tags', async () => {
    const db = await createTestDb();
    const n1 = await nb(db, 'one');
    const d1 = await documentsRepo.create(db, doc());
    const a = await tagsRepo.ensure(db, 'Exam');
    const b = await tagsRepo.ensure(db, 'Week 3');
    await expect(tagsRepo.ensure(db, '   ')).rejects.toThrow();
    await expect(tagsRepo.rename(db, b, 'exam')).rejects.toThrow(/already exists/);
    await tagsRepo.rename(db, b, 'Week three');

    await tagsRepo.addToItems(db, a, [ref('notebook', n1), ref('document', d1)]);
    await tagsRepo.addToItems(db, a, [ref('notebook', n1)]); // idempotent
    expect((await tagsRepo.list(db)).map((t) => [t.name, t.itemCount])).toEqual([
      ['Exam', 2],
      ['Week three', 0],
    ]);
    await tagsRepo.setForItem(db, ref('notebook', n1), [b]);
    expect(await tagsRepo.tagIdsFor(db, ref('notebook', n1))).toEqual([b]);
    await tagsRepo.removeFromItems(db, a, [ref('document', d1)]);
    expect(await tagsRepo.tagIdsFor(db, ref('document', d1))).toEqual([]);

    await tagsRepo.remove(db, b);
    expect(await tagsRepo.tagIdsFor(db, ref('notebook', n1))).toEqual([]);
    expect(await notebooksRepo.get(db, n1)).not.toBeNull();
  });
});

describe('document dedupe', () => {
  it('finds stored copies by hash, preferring live ones, and lists unhashed candidates by size', async () => {
    const db = await createTestDb();
    const old = await documentsRepo.create(db, doc({ sizeBytes: 42, filePath: 'documents/old.pdf' }));
    const other = await documentsRepo.create(db, doc({ sizeBytes: 7 }));
    expect(await documentsRepo.listUnhashed(db, 42)).toEqual([{ id: old, filePath: 'documents/old.pdf' }]);
    await documentsRepo.setHash(db, old, 'abc');
    expect(await documentsRepo.listUnhashed(db, 42)).toEqual([]);
    expect(await documentsRepo.findByHash(db, 'abc')).toMatchObject({ id: old, deletedAt: null });
    expect(await documentsRepo.findByHash(db, 'nope')).toBeNull();

    const copy = await documentsRepo.create(db, doc({ contentHash: 'def' }));
    await notesLibraryRepo.trash(db, [ref('document', copy)], 77);
    expect(await documentsRepo.findByHash(db, 'def')).toMatchObject({ id: copy, deletedAt: 77 });
    expect(other).toBeTruthy();
  });
});

describe('global search', () => {
  it('skips trashed items and finds folders and items by folder or tag name', async () => {
    const db = await createTestDb();
    const f = await foldersRepo.create(db, { name: 'Thermodynamics', parentId: null, color: '#F97316' });
    const n1 = await nb(db, 'Entropy notes');
    const n2 = await nb(db, 'Entropy draft');
    const d1 = await documentsRepo.create(db, doc({ title: 'Entropy slides' }));
    await notesLibraryRepo.move(db, [ref('notebook', n1)], f);
    await notesLibraryRepo.trash(db, [ref('notebook', n2), ref('document', d1)]);

    const r = await searchAll(db, 'entropy');
    expect(r.map((x) => `${x.kind}:${x.title}`)).toEqual(['notebook:Entropy notes']);
    expect(r[0]!.subtitle).toBe('Thermodynamics');

    const byFolder = await searchAll(db, 'thermo');
    expect(byFolder.map((x) => x.kind).sort()).toEqual(['folder', 'notebook']);

    await foldersRepo.trash(db, f);
    expect(await searchAll(db, 'thermo')).toEqual([]);

    const tag = await tagsRepo.ensure(db, 'quals');
    const n3 = await nb(db, 'Plain');
    await tagsRepo.addToItems(db, tag, [ref('notebook', n3)]);
    expect((await searchAll(db, 'quals')).map((x) => x.id)).toEqual([n3]);
  });
});
