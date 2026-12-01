/**
 * @jest-environment node
 */
import { inkRepo } from '@/database/repositories/ink';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { computeBBox } from '@/features/ink/geometry';
import type { InkStroke } from '@/features/ink/types';

import { createTestDb } from '../helpers/nodeDb';

function stroke(id: string, x = 10): InkStroke {
  const points = [x, 10, 0.5, x + 50, 60, 0.9, x + 100, 10, 0.4];
  return { id, tool: 'pen', color: '#1B1F24', width: 3, opacity: 1, points, bbox: computeBBox(points), z: 0, createdAt: 1 };
}

describe('notebooksRepo', () => {
  it('creates a notebook with one page and lists it', async () => {
    const db = await createTestDb();
    const id = await notebooksRepo.create(db, { title: ' Lecture 5 ', courseId: null, paperTemplate: 'grid' });
    const nb = await notebooksRepo.get(db, id);
    expect(nb).toMatchObject({ title: 'Lecture 5', pageCount: 1, paperTemplate: 'grid' });
    const pages = await notebooksRepo.listPages(db, id);
    expect(pages[0]).toMatchObject({ position: 0, template: 'grid', width: 1000, height: 1414 });
    await expect(notebooksRepo.create(db, { title: '', courseId: null, paperTemplate: 'blank' })).rejects.toThrow();
  });

  it('adds, moves, duplicates and deletes pages keeping positions contiguous', async () => {
    const db = await createTestDb();
    const id = await notebooksRepo.create(db, { title: 'N', courseId: null, paperTemplate: 'lined' });
    const [first] = await notebooksRepo.listPages(db, id);
    const second = await notebooksRepo.addPage(db, id, 'lined');
    const inserted = await notebooksRepo.addPage(db, id, 'dotted', 0); // after first
    let pages = await notebooksRepo.listPages(db, id);
    expect(pages.map((p) => p.id)).toEqual([first!.id, inserted, second]);
    expect(pages.map((p) => p.position)).toEqual([0, 1, 2]);

    await notebooksRepo.movePage(db, second, 0);
    pages = await notebooksRepo.listPages(db, id);
    expect(pages.map((p) => p.id)).toEqual([second, first!.id, inserted]);

    await inkRepo.addStrokes(db, { kind: 'notebook', pageId: first!.id }, [stroke('s1')]);
    await inkRepo.upsertText(db, { kind: 'notebook', pageId: first!.id }, {
      id: 't1', kind: 'text', x: 5, y: 5, width: 200, text: 'Hello', fontSize: 20, color: '#000000', z: 0,
    });
    const copy = await notebooksRepo.duplicatePage(db, first!.id);
    pages = await notebooksRepo.listPages(db, id);
    expect(pages.map((p) => p.id)).toEqual([second, first!.id, copy, inserted]);
    const copied = await inkRepo.load(db, { kind: 'notebook', pageId: copy });
    expect(copied.strokes).toHaveLength(1);
    expect(copied.strokes[0]!.id).not.toBe('s1');
    expect(copied.texts[0]!.text).toBe('Hello');

    await notebooksRepo.deletePage(db, second);
    pages = await notebooksRepo.listPages(db, id);
    expect(pages.map((p) => p.position)).toEqual([0, 1, 2]);
  });

  it('refuses to delete the last page and cascades on notebook delete', async () => {
    const db = await createTestDb();
    const id = await notebooksRepo.create(db, { title: 'N', courseId: null, paperTemplate: 'blank' });
    const [only] = await notebooksRepo.listPages(db, id);
    await expect(notebooksRepo.deletePage(db, only!.id)).rejects.toThrow(/at least one page/);
    await inkRepo.addStrokes(db, { kind: 'notebook', pageId: only!.id }, [stroke('s1')]);
    expect(await notebooksRepo.strokeCount(db, id)).toBe(1);
    await notebooksRepo.remove(db, id);
    expect(await db.getFirstAsync('SELECT * FROM strokes')).toBeNull();
  });
});

describe('inkRepo', () => {
  it('round-trips notebook strokes and supports update/remove', async () => {
    const db = await createTestDb();
    const id = await notebooksRepo.create(db, { title: 'N', courseId: null, paperTemplate: 'blank' });
    const [page] = await notebooksRepo.listPages(db, id);
    const target = { kind: 'notebook' as const, pageId: page!.id };
    await inkRepo.addStrokes(db, target, [stroke('a'), stroke('b', 300)]);
    let ink = await inkRepo.load(db, target);
    expect(ink.strokes.map((s) => s.id)).toEqual(['a', 'b']);
    expect(ink.strokes[0]!.points[3]).toBeCloseTo(60);

    const moved = { ...ink.strokes[0]!, points: ink.strokes[0]!.points.map((v, i) => (i % 3 === 0 ? v + 100 : v)) };
    moved.bbox = computeBBox(moved.points);
    await inkRepo.updateStrokes(db, target, [moved]);
    await inkRepo.removeStrokes(db, target, ['b']);
    ink = await inkRepo.load(db, target);
    expect(ink.strokes).toHaveLength(1);
    expect(ink.strokes[0]!.bbox.minX).toBeCloseTo(110);
  });

  it('stores PDF annotations per document page with style', async () => {
    const db = await createTestDb();
    await db.runAsync(
      "INSERT INTO documents (id, title, file_name, file_path, mime_type, created_at, updated_at) VALUES ('d', 'Doc', 'a.pdf', 'documents/a.pdf', 'application/pdf', 0, 0)",
    );
    const p0 = { kind: 'pdf' as const, documentId: 'd', pageIndex: 0 };
    const p1 = { kind: 'pdf' as const, documentId: 'd', pageIndex: 1 };
    await inkRepo.addStrokes(db, p0, [{ ...stroke('h'), tool: 'highlighter', color: '#FACC15', width: 18, opacity: 0.3 }]);
    await inkRepo.addStrokes(db, p1, [stroke('i')]);
    await inkRepo.upsertText(db, p0, { id: 'tx', kind: 'text', x: 1, y: 2, width: 100, text: 'note', fontSize: 18, color: '#C2261D', z: 1 });
    const page0 = await inkRepo.load(db, p0);
    expect(page0.strokes).toHaveLength(1);
    expect(page0.strokes[0]).toMatchObject({ tool: 'highlighter', color: '#FACC15', width: 18, opacity: 0.3 });
    expect(page0.texts[0]).toMatchObject({ text: 'note', color: '#C2261D' });
    expect((await inkRepo.load(db, p1)).strokes.map((s) => s.id)).toEqual(['i']);
    await db.runAsync("DELETE FROM documents WHERE id = 'd'");
    expect(await db.getFirstAsync('SELECT * FROM pdf_annotations')).toBeNull();
  });
});
