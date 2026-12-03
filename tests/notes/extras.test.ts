/**
 * @jest-environment node
 */
import { closedNotesRepo } from '@/database/repositories/closedNotes';
import { inkRepo } from '@/database/repositories/ink';
import { normalizeUrl, noteLinksRepo } from '@/database/repositories/noteLinks';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { notesLibraryRepo } from '@/database/repositories/notesLibrary';
import { outlineLabel, pageBookmarksRepo } from '@/database/repositories/pageBookmarks';
import type { ImageElement } from '@/features/ink/types';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';

async function notebook(db: NodeSqlDatabase, title: string, pages = 1) {
  const id = await notebooksRepo.create(db, { title, courseId: null, paperTemplate: 'lined' });
  for (let i = 1; i < pages; i++) await notebooksRepo.addPage(db, id, 'lined');
  const list = await notebooksRepo.listPages(db, id);
  return { id, pages: list.map((p) => p.id) };
}

async function document(db: NodeSqlDatabase, id: string, title: string) {
  await db.runAsync(
    "INSERT INTO documents (id, title, file_name, file_path, mime_type, created_at, updated_at) VALUES (?, ?, 'x.pdf', ?, 'application/pdf', 1, 1)",
    [id, title, `documents/${id}.pdf`],
  );
}

const image = (id: string, over: Partial<ImageElement> = {}): ImageElement => ({
  id,
  kind: 'image',
  file: `notebook-images/${id}.jpg`,
  x: 100,
  y: 200,
  width: 300,
  height: 200,
  rotation: 0,
  z: 1,
  ...over,
});

describe('images on notebook pages', () => {
  it('saves, updates, loads and removes images with the page ink', async () => {
    const db = await createTestDb();
    const nb = await notebook(db, 'Physics');
    const target = { kind: 'notebook' as const, pageId: nb.pages[0]! };
    await inkRepo.upsertImage(db, target, image('i1'));
    await inkRepo.upsertImage(db, target, image('i2', { z: 2 }));
    await inkRepo.upsertImage(db, target, image('i1', { x: 150, rotation: 0.5, width: 600, height: 400 }));
    const ink = await inkRepo.load(db, target);
    expect(ink.images.map((i) => i.id)).toEqual(['i1', 'i2']);
    expect(ink.images[0]).toMatchObject({ x: 150, rotation: 0.5, width: 600, height: 400, file: 'notebook-images/i1.jpg' });
    await inkRepo.removeImage(db, target, 'i2');
    expect((await inkRepo.load(db, target)).images).toHaveLength(1);
    // PDF pages never hold images.
    expect((await inkRepo.load(db, { kind: 'pdf', documentId: 'none', pageIndex: 0 })).images).toEqual([]);
  });

  it('copies images when a page or notebook is duplicated, sharing the file', async () => {
    const db = await createTestDb();
    const nb = await notebook(db, 'Biology');
    await inkRepo.upsertImage(db, { kind: 'notebook', pageId: nb.pages[0]! }, image('cell'));
    const copyPage = await notebooksRepo.duplicatePage(db, nb.pages[0]!);
    const copied = await inkRepo.load(db, { kind: 'notebook', pageId: copyPage });
    expect(copied.images).toHaveLength(1);
    expect(copied.images[0]!.id).not.toBe('cell');
    expect(copied.images[0]!.file).toBe('notebook-images/cell.jpg');

    const copyNb = await notesLibraryRepo.duplicateNotebook(db, nb.id);
    const pages = await notebooksRepo.listPages(db, copyNb);
    expect((await inkRepo.load(db, { kind: 'notebook', pageId: pages[0]!.id })).images).toHaveLength(1);
  });

  it('reports stored files no page uses, and cascades with the page', async () => {
    const db = await createTestDb();
    const nb = await notebook(db, 'Art', 2);
    await inkRepo.upsertImage(db, { kind: 'notebook', pageId: nb.pages[1]! }, image('a'));
    const files = ['notebook-images/a.jpg', 'notebook-images/orphan.jpg'];
    expect(await inkRepo.unusedImageFiles(db, files)).toEqual(['notebook-images/orphan.jpg']);
    await notebooksRepo.deletePage(db, nb.pages[1]!);
    expect(await inkRepo.unusedImageFiles(db, files)).toEqual(files);
  });
});

describe('links and backlinks', () => {
  it('normalises web addresses and refuses unsafe schemes', () => {
    expect(normalizeUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(normalizeUrl('example.org/notes')).toBe('https://example.org/notes');
    expect(normalizeUrl('mailto:prof@uni.edu')).toBe('mailto:prof@uni.edu');
    expect(normalizeUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeUrl('file:///etc/passwd')).toBeNull();
    expect(normalizeUrl('not a url')).toBeNull();
    expect(normalizeUrl('')).toBeNull();
  });

  it('links pages, notebooks, documents and addresses, and reads backlinks from the other end', async () => {
    const db = await createTestDb();
    const la = await notebook(db, 'Linear algebra', 3);
    const ctrl = await notebook(db, 'Control systems', 2);
    await document(db, 'pca', 'PCA paper');

    await noteLinksRepo.create(db, {
      sourceNotebookId: ctrl.id,
      sourcePageId: ctrl.pages[1]!,
      region: { x: 10, y: 20, width: 100, height: 40 },
      target: { kind: 'page', id: la.pages[2]! },
    });
    await noteLinksRepo.create(db, { sourceNotebookId: ctrl.id, sourcePageId: ctrl.pages[0]!, target: { kind: 'notebook', id: la.id } });
    await noteLinksRepo.create(db, {
      sourceNotebookId: la.id,
      sourcePageId: la.pages[2]!,
      target: { kind: 'document', id: 'pca', pageIndex: 4 },
      label: 'Eigenvectors in PCA',
    });
    await noteLinksRepo.create(db, { sourceNotebookId: la.id, sourcePageId: la.pages[0]!, target: { kind: 'url', url: 'example.com' } });

    const out = await noteLinksRepo.outgoing(db, ctrl.id);
    expect(out.map((l) => [l.sourcePageIndex, l.targetTitle])).toEqual([
      [0, 'Linear algebra'],
      [1, 'Linear algebra, page 3'],
    ]);
    expect(out[1]!.region).toEqual({ x: 10, y: 20, width: 100, height: 40 });
    expect(out[1]!.targetNotebookId).toBe(la.id);
    expect(out[1]!.targetPageIndex).toBe(2);

    const back = await noteLinksRepo.backlinksToNotebook(db, la.id);
    expect(back.map((l) => [l.sourceTitle, l.sourcePageIndex])).toEqual([
      ['Control systems', 0],
      ['Control systems', 1],
    ]);
    const docBack = await noteLinksRepo.backlinksToDocument(db, 'pca');
    expect(docBack).toHaveLength(1);
    expect(docBack[0]!.targetTitle).toBe('Eigenvectors in PCA');
    expect(docBack[0]!.targetPageIndex).toBe(4);

    const laOut = await noteLinksRepo.outgoing(db, la.id);
    expect(laOut.find((l) => l.target.kind === 'url')!.target).toEqual({ kind: 'url', url: 'https://example.com' });
    expect(await noteLinksRepo.all(db)).toHaveLength(4);
  });

  it('validates links', async () => {
    const db = await createTestDb();
    const a = await notebook(db, 'A');
    const b = await notebook(db, 'B');
    await expect(
      noteLinksRepo.create(db, { sourceNotebookId: a.id, sourcePageId: a.pages[0]!, target: { kind: 'url', url: 'javascript:void(0)' } }),
    ).rejects.toThrow(/web address/);
    await expect(
      noteLinksRepo.create(db, { sourceNotebookId: a.id, sourcePageId: a.pages[0]!, target: { kind: 'page', id: a.pages[0]! } }),
    ).rejects.toThrow(/itself/);
    // The source page must belong to the source notebook.
    await expect(
      noteLinksRepo.create(db, { sourceNotebookId: a.id, sourcePageId: b.pages[0]!, target: { kind: 'notebook', id: b.id } }),
    ).rejects.toThrow(/not found/);
  });

  it('marks trashed targets and removes links when either end is deleted', async () => {
    const db = await createTestDb();
    const a = await notebook(db, 'A', 2);
    const b = await notebook(db, 'B', 2);
    await document(db, 'd', 'Doc');
    await noteLinksRepo.create(db, { sourceNotebookId: a.id, sourcePageId: a.pages[0]!, target: { kind: 'notebook', id: b.id } });
    await noteLinksRepo.create(db, { sourceNotebookId: a.id, sourcePageId: a.pages[0]!, target: { kind: 'page', id: b.pages[1]! } });
    await noteLinksRepo.create(db, { sourceNotebookId: a.id, sourcePageId: a.pages[1]!, target: { kind: 'document', id: 'd' } });
    await noteLinksRepo.create(db, { sourceNotebookId: b.id, sourcePageId: b.pages[0]!, target: { kind: 'notebook', id: a.id } });

    await db.runAsync('UPDATE notebooks SET deleted_at = 5 WHERE id = ?', [b.id]);
    expect((await noteLinksRepo.outgoing(db, a.id)).filter((l) => l.trashed)).toHaveLength(2);
    expect((await noteLinksRepo.backlinksToNotebook(db, a.id))[0]!.sourceTrashed).toBe(true);

    await notebooksRepo.deletePage(db, b.pages[1]!);
    expect(await noteLinksRepo.outgoing(db, a.id)).toHaveLength(2);
    await db.runAsync("DELETE FROM documents WHERE id = 'd'");
    expect(await noteLinksRepo.outgoing(db, a.id)).toHaveLength(1);
    await notebooksRepo.remove(db, b.id);
    expect(await noteLinksRepo.all(db)).toHaveLength(0);
  });
});

describe('page bookmarks and outline', () => {
  it('lists bookmarks in page order as the outline', async () => {
    const db = await createTestDb();
    const nb = await notebook(db, 'Signals', 4);
    expect(await pageBookmarksRepo.toggle(db, nb.pages[3]!)).toBe(true);
    await pageBookmarksRepo.set(db, nb.pages[1]!, '  Fourier   series ');
    const outline = await pageBookmarksRepo.forNotebook(db, nb.id);
    expect(outline.map(outlineLabel)).toEqual(['Fourier series', 'Page 4']);
    await notebooksRepo.movePage(db, nb.pages[3]!, 0);
    expect((await pageBookmarksRepo.forNotebook(db, nb.id)).map(outlineLabel)).toEqual(['Page 1', 'Fourier series']);
    expect(await pageBookmarksRepo.toggle(db, nb.pages[3]!)).toBe(false);
    expect(await pageBookmarksRepo.forNotebook(db, nb.id)).toHaveLength(1);
    await expect(pageBookmarksRepo.set(db, nb.pages[0]!, 'x'.repeat(200))).rejects.toThrow(/under/);
  });
});

describe('recently closed notes', () => {
  it('remembers the page, lists newest first and skips the trash and open notes', async () => {
    const db = await createTestDb();
    const a = await notebook(db, 'A', 5);
    const b = await notebook(db, 'B', 2);
    const c = await notebook(db, 'C');
    await closedNotesRepo.record(db, a.id, 3, 1000);
    await closedNotesRepo.record(db, b.id, 9, 2000);
    await closedNotesRepo.record(db, c.id, 0, 3000);
    expect(await closedNotesRepo.lastPage(db, a.id)).toBe(3);
    expect(await closedNotesRepo.lastPage(db, b.id)).toBe(1);
    expect(await closedNotesRepo.lastPage(db, 'never')).toBe(0);
    expect((await closedNotesRepo.recent(db)).map((r) => r.title)).toEqual(['C', 'B', 'A']);
    expect((await closedNotesRepo.recent(db, 8, [c.id])).map((r) => r.title)).toEqual(['B', 'A']);
    await db.runAsync('UPDATE notebooks SET deleted_at = 1 WHERE id = ?', [b.id]);
    expect((await closedNotesRepo.recent(db)).map((r) => r.title)).toEqual(['C', 'A']);
    await closedNotesRepo.record(db, a.id, 1, 4000);
    expect((await closedNotesRepo.recent(db))[0]).toMatchObject({ title: 'A', page: 1 });
  });

  it('keeps a bounded history', async () => {
    const db = await createTestDb();
    const ids: string[] = [];
    for (let i = 0; i < 35; i++) ids.push((await notebook(db, `N${i}`)).id);
    for (let i = 0; i < ids.length; i++) await closedNotesRepo.record(db, ids[i]!, 0, 1000 + i);
    const n = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM closed_notes');
    expect(n?.n).toBe(30);
  });
});
