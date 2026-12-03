import { notebooksRepo } from '@/database/repositories/notebooks';
import { recallRepo } from '@/database/repositories/recall';

import { createTestDb } from '../helpers/nodeDb';

const NOW = new Date(2026, 10, 18, 10, 0).getTime();

async function setup() {
  const db = await createTestDb();
  const notebookId = await notebooksRepo.create(db, { title: 'Signals', courseId: null, paperTemplate: 'lined' }, NOW);
  const [page] = await notebooksRepo.listPages(db, notebookId);
  return { db, notebookId, pageId: page!.id };
}

describe('recallRepo', () => {
  it('creates a cover that is due immediately and keeps the lasso outline', async () => {
    const { db, notebookId, pageId } = await setup();
    await recallRepo.create(db, { notebookId, pageId, x: 10, y: 20, width: 200, height: 40, outline: [10, 20, 210, 20, 210, 60], label: 'Laplace pair' }, NOW);
    const [c] = await recallRepo.forNotebook(db, notebookId);
    expect(c).toMatchObject({ x: 10, width: 200, label: 'Laplace pair', reviews: 0 });
    expect(c!.outline).toEqual([10, 20, 210, 20, 210, 60]);
    expect(c!.dueAt).toBeLessThanOrEqual(NOW);
    const due = await recallRepo.dueByNotebook(db, NOW);
    expect(due).toEqual([expect.objectContaining({ notebookId, due: 1, firstPageIndex: 0 })]);
  });

  it('rejects an empty selection', async () => {
    const { db, notebookId, pageId } = await setup();
    await expect(recallRepo.create(db, { notebookId, pageId, x: 0, y: 0, width: 0, height: 10 }, NOW)).rejects.toThrow(/Select some ink/);
  });

  it('schedules the next recall with FSRS: Good pushes it later than Again', async () => {
    const { db, notebookId, pageId } = await setup();
    const a = await recallRepo.create(db, { notebookId, pageId, x: 0, y: 0, width: 50, height: 50 }, NOW);
    const b = await recallRepo.create(db, { notebookId, pageId, x: 0, y: 60, width: 50, height: 50 }, NOW);
    const again = await recallRepo.review(db, a, 1, NOW);
    const good = await recallRepo.review(db, b, 3, NOW);
    expect(again.reviews).toBe(1);
    expect(good.dueAt).toBeGreaterThan(again.dueAt);
    expect((await recallRepo.dueByNotebook(db, NOW))).toEqual([]);
  });

  it('goes away with its notebook', async () => {
    const { db, notebookId, pageId } = await setup();
    await recallRepo.create(db, { notebookId, pageId, x: 0, y: 0, width: 50, height: 50 }, NOW);
    await db.runAsync('DELETE FROM notebooks WHERE id = ?', [notebookId]);
    expect(await recallRepo.forNotebook(db, notebookId)).toEqual([]);
  });

  it('leaves trashed notebooks out of the due list', async () => {
    const { db, notebookId, pageId } = await setup();
    await recallRepo.create(db, { notebookId, pageId, x: 0, y: 0, width: 50, height: 50 }, NOW);
    await db.runAsync('UPDATE notebooks SET deleted_at = ? WHERE id = ?', [NOW, notebookId]);
    expect(await recallRepo.dueByNotebook(db, NOW)).toEqual([]);
  });
});
