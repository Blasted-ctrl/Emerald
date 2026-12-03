/**
 * @jest-environment node
 */
import { lessonsRepo, validateLessonInput, type LessonInput } from '@/database/repositories/lessons';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { pageEmbedsRepo } from '@/database/repositories/pageEmbeds';
import { LESSON_SCHEMA_VERSION } from '@/features/lessons/schema';
import { STARTER_LESSON } from '@/features/lessons/starter';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';

const T = new Date(2026, 10, 2, 9).getTime();
const input = (over: Partial<LessonInput> = {}): LessonInput => ({ ...STARTER_LESSON, courseId: null, conceptId: null, ...over });

async function concept(db: NodeSqlDatabase, id = 'k1', name = 'Resonance') {
  await db.runAsync('INSERT INTO concepts (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', [id, name, T, T]);
  return id;
}

const evidence = (db: NodeSqlDatabase) =>
  db.getAllAsync<{ concept_id: string; source_kind: string; source_id: string; outcome: number; kind: string; notes: string }>(
    'SELECT concept_id, source_kind, source_id, outcome, kind, notes FROM learning_evidence ORDER BY created_at, id',
  );

describe('lessons repository', () => {
  it('stores validated lessons and lists them with their concept and progress', async () => {
    const db = await createTestDb();
    await concept(db);
    const id = await lessonsRepo.create(db, input({ title: '  RLC  ', conceptId: 'k1' }), T);
    const got = await lessonsRepo.get(db, id);
    expect(got).toMatchObject({ title: 'RLC', conceptName: 'Resonance', blockCount: STARTER_LESSON.content.blocks.length, origin: 'user' });
    expect(got!.content!.blocks.map((b) => b.id)).toEqual(STARTER_LESSON.content.blocks.map((b) => b.id));
    const [row] = await lessonsRepo.list(db);
    expect(row).toMatchObject({ id, progress: null });
    const ai = await lessonsRepo.create(db, input({ title: 'Drafted' }), T + 1, 'ai');
    expect((await lessonsRepo.get(db, ai))!.origin).toBe('ai');
  });

  it('refuses invalid input and never stores invalid content', async () => {
    const db = await createTestDb();
    expect(validateLessonInput(input({ title: ' ' }))).toEqual({ ok: false, error: 'Give the lesson a title' });
    await expect(lessonsRepo.create(db, input({ content: { version: LESSON_SCHEMA_VERSION, blocks: [{ id: 'x', type: 'poll' }] } }))).rejects.toThrow(/unknown block type/);
    await expect(lessonsRepo.create(db, input({ content: { version: 9, blocks: [] } }))).rejects.toThrow(/newer/);
    const id = await lessonsRepo.create(db, input(), T);
    await expect(lessonsRepo.update(db, id, input({ content: { version: 1, blocks: [] } }))).rejects.toThrow(/at least one block/);
    await expect(lessonsRepo.update(db, 'missing', input())).rejects.toThrow(/no longer exists/);
    // Content corrupted outside the app is reported, not played.
    await db.runAsync("UPDATE lessons SET content = '{\"version\":1,\"blocks\":[{\"id\":\"a\",\"type\":\"nope\"}]}' WHERE id = ?", [id]);
    const broken = await lessonsRepo.get(db, id);
    expect(broken!.content).toBeNull();
    expect(broken!.errors[0]).toMatch(/unknown block type/);
  });

  it('edits blocks: reorder, change and delete, keeping progress on the blocks that remain', async () => {
    const db = await createTestDb();
    const id = await lessonsRepo.create(db, input(), T);
    await lessonsRepo.saveProgress(db, id, { currentIndex: 2, state: { predict: { shown: true, choice: 2 }, explain: { done: true } }, completed: false }, null, T + 1);
    const blocks = [...STARTER_LESSON.content.blocks].reverse().filter((b) => b.id !== 'explain');
    await lessonsRepo.update(db, id, input({ title: 'Reordered', content: { version: 1, blocks } }), T + 2);
    const after = await lessonsRepo.get(db, id);
    expect(after!.content!.blocks[0]!.id).toBe('reflect');
    expect(after!.blockCount).toBe(blocks.length);
    const [summary] = await lessonsRepo.list(db);
    expect(summary!.progress).toMatchObject({ done: 1, total: blocks.length });
  });

  it('saves progress after each step and resumes it in a later session', async () => {
    const db = await createTestDb();
    const id = await lessonsRepo.create(db, input(), T);
    expect(await lessonsRepo.getProgress(db, id)).toBeNull();
    await lessonsRepo.saveProgress(db, id, { currentIndex: 1, state: { predict: { shown: true, choice: 0 } }, completed: false }, null, T + 10);
    const { progress } = await lessonsRepo.saveProgress(db, id, { currentIndex: 2, state: { predict: { shown: true, choice: 0 }, explain: { done: true }, example: { revealed: 1 } }, completed: false }, null, T + 20);
    expect(progress).toMatchObject({ run: 1, currentIndex: 2, startedAt: T + 10, updatedAt: T + 20, completedAt: null });
    const again = await lessonsRepo.getProgress(db, id);
    expect(again!.state).toEqual({ predict: { shown: true, choice: 0 }, explain: { done: true }, example: { revealed: 1 } });
    const done = await lessonsRepo.saveProgress(db, id, { currentIndex: 7, state: again!.state, completed: true }, null, T + 30);
    expect(done.progress.completedAt).toBe(T + 30);
    // Completion time is kept on later saves.
    expect((await lessonsRepo.saveProgress(db, id, { currentIndex: 0, state: again!.state, completed: true }, null, T + 40)).progress.completedAt).toBe(T + 30);
    expect((await lessonsRepo.inProgress(db)).length).toBe(0);
  });

  it('records answers as learning evidence only when a concept is linked', async () => {
    const db = await createTestDb();
    await concept(db);
    const linked = await lessonsRepo.create(db, input({ title: 'Linked', conceptId: 'k1' }), T);
    const plain = await lessonsRepo.create(db, input({ title: 'Plain' }), T);

    const r = await lessonsRepo.saveProgress(db, linked, { currentIndex: 3, state: { 'check-number': { attempts: 1, correct: false } }, completed: false }, { blockId: 'check-number', outcome: 0, kind: 'procedure' }, T + 5);
    expect(r.evidenceWritten).toBe(1);
    expect((await lessonsRepo.saveProgress(db, plain, { currentIndex: 3, state: {}, completed: false }, { blockId: 'check-number', outcome: 1, kind: 'procedure' }, T + 6)).evidenceWritten).toBe(0);
    expect(await evidence(db)).toEqual([{ concept_id: 'k1', source_kind: 'self_check', source_id: `lesson:${linked}:1:check-number`, outcome: 0, kind: 'procedure', notes: 'Lesson: Linked' }]);

    // The same block in the same run replaces its evidence instead of adding more.
    await lessonsRepo.saveProgress(db, linked, { currentIndex: 3, state: {}, completed: false }, { blockId: 'check-number', outcome: 1, kind: 'procedure' }, T + 7);
    expect((await evidence(db)).map((e) => e.outcome)).toEqual([1]);

    // A restart is a new run: answers add new evidence and the old stays.
    const restarted = await lessonsRepo.restart(db, linked, T + 100);
    expect(restarted).toMatchObject({ run: 2, currentIndex: 0, state: {}, completedAt: null, startedAt: T + 100 });
    await lessonsRepo.saveProgress(db, linked, { currentIndex: 6, state: {}, completed: false }, { blockId: 'recall', outcome: 0.5, kind: 'recall' }, T + 110);
    expect((await evidence(db)).map((e) => e.source_id)).toEqual([`lesson:${linked}:1:check-number`, `lesson:${linked}:2:recall`]);

    // Deleting the lesson keeps the evidence it produced but removes its progress.
    await lessonsRepo.remove(db, linked);
    expect(await lessonsRepo.getProgress(db, linked)).toBeNull();
    expect((await evidence(db)).length).toBe(2);
    await expect(lessonsRepo.saveProgress(db, linked, { currentIndex: 0, state: {}, completed: false })).rejects.toThrow(/no longer exists/);
  });

  it('writes no evidence when the linked concept was deleted', async () => {
    const db = await createTestDb();
    await concept(db);
    const id = await lessonsRepo.create(db, input({ conceptId: 'k1' }), T);
    await db.runAsync("DELETE FROM concepts WHERE id = 'k1'");
    expect((await lessonsRepo.get(db, id))!.conceptId).toBeNull();
    expect((await lessonsRepo.saveProgress(db, id, { currentIndex: 0, state: {}, completed: false }, { blockId: 'recall', outcome: 1, kind: 'recall' })).evidenceWritten).toBe(0);
  });

  it('removes cards embedding a lesson when the lesson is deleted', async () => {
    const db = await createTestDb();
    const id = await lessonsRepo.create(db, input(), T);
    const nb = await notebooksRepo.create(db, { title: 'Week 1', courseId: null, paperTemplate: 'lined' });
    const [page] = await notebooksRepo.listPages(db, nb);
    await pageEmbedsRepo.create(db, { notebookId: nb, pageId: page!.id, kind: 'lesson', targetId: id, x: 10, y: 10, width: 340, height: 92 }, T);
    expect((await pageEmbedsRepo.forNotebook(db, nb)).length).toBe(1);
    await lessonsRepo.remove(db, id);
    expect(await pageEmbedsRepo.forNotebook(db, nb)).toEqual([]);
  });
});
