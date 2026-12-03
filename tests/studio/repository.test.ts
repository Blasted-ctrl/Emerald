/**
 * @jest-environment node
 */
import { LATEST_SCHEMA_VERSION, migrate, MIGRATIONS } from '@/database/migrations';
import { studioRepo, type NewArtifact } from '@/database/repositories/studio';
import { inputsHash } from '@/features/studio/cache';
import { DEFAULT_SETTINGS } from '@/features/studio/settings';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';

const artifact = (patch: Partial<NewArtifact> = {}): NewArtifact => ({
  kind: 'guide',
  title: 'Fourier series',
  courseId: null,
  conceptId: null,
  topic: 'Fourier series',
  settings: DEFAULT_SETTINGS,
  sources: [],
  inputsHash: 'h1',
  promptVersion: '1.0.0',
  schemaVersion: 1,
  contentJson: '{"title":"Fourier series","v":1}',
  warnings: [],
  model: 'model-a',
  ...patch,
});

let db: NodeSqlDatabase;
beforeEach(async () => {
  db = await createTestDb();
});

describe('migration 13', () => {
  it('is registered once as version 13 and re-running is a no-op', async () => {
    const m = MIGRATIONS.filter((x) => x.version === 13);
    expect(m).toHaveLength(1);
    expect(m[0]!.sql).toContain('studio_artifacts');
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(13);
    expect(await migrate(db)).toEqual({ from: LATEST_SCHEMA_VERSION, to: LATEST_SCHEMA_VERSION });
    await db.execAsync(m[0]!.sql);
    const tables = (await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'studio_%'")).map((r) => r.name).sort();
    expect(tables).toEqual(['studio_artifacts', 'studio_questions']);
  });
});

describe('studio repository', () => {
  it('stores, reads and finds outputs by kind and inputs hash', async () => {
    await db.runAsync("INSERT INTO courses (id, name, color, created_at, updated_at) VALUES ('c1', 'Signals', '#123456', 0, 0)");
    const id = await studioRepo.create(db, artifact({ courseId: 'c1', warnings: ['One citation removed'] }), 100);
    const rec = await studioRepo.get(db, id);
    expect(rec).toMatchObject({ kind: 'guide', courseName: 'Signals', courseColor: '#123456', warnings: ['One citation removed'], state: {}, hasPrevious: false, generatedAt: 100 });
    expect(rec!.settings).toEqual(DEFAULT_SETTINGS);
    expect((await studioRepo.findCached(db, 'guide', 'h1'))?.id).toBe(id);
    expect(await studioRepo.findCached(db, 'faq', 'h1')).toBeNull();
    expect(await studioRepo.findCached(db, 'guide', 'other')).toBeNull();
  });

  it('keeps an output when its course is deleted', async () => {
    await db.runAsync("INSERT INTO courses (id, name, color, created_at, updated_at) VALUES ('c1', 'Signals', '#000', 0, 0)");
    const id = await studioRepo.create(db, artifact({ courseId: 'c1' }));
    await db.runAsync("DELETE FROM courses WHERE id = 'c1'");
    expect((await studioRepo.get(db, id))?.courseId).toBeNull();
  });

  it('regenerates in place, keeps one previous version and can undo', async () => {
    const id = await studioRepo.create(db, artifact(), 100);
    await studioRepo.saveState(db, id, { checked: [1] });
    const q = await studioRepo.addQuestion(db, { artifactId: id, chapter: 0, segment: 0, question: 'Why?' });
    expect(q).toBeTruthy();
    await studioRepo.replaceContent(db, id, { title: 'Fourier series v2', contentJson: '{"v":2}', warnings: [], model: 'model-b', inputsHash: 'h2', promptVersion: '1.1.0', schemaVersion: 1, sources: [] }, 200);
    let rec = await studioRepo.get(db, id);
    expect(rec).toMatchObject({ title: 'Fourier series v2', contentJson: '{"v":2}', model: 'model-b', inputsHash: 'h2', promptVersion: '1.1.0', state: {}, hasPrevious: true, generatedAt: 200 });
    expect(await studioRepo.listQuestions(db, id)).toEqual([]);
    expect((await studioRepo.findCached(db, 'guide', 'h2'))?.id).toBe(id);
    expect(await studioRepo.count(db)).toBe(1);

    expect(await studioRepo.undoRegenerate(db, id, 300)).toBe(true);
    rec = await studioRepo.get(db, id);
    expect(rec).toMatchObject({ title: 'Fourier series', contentJson: '{"title":"Fourier series","v":1}', model: 'model-a', inputsHash: 'h1', promptVersion: '1.0.0', hasPrevious: false, generatedAt: 100, updatedAt: 300 });
    expect(await studioRepo.undoRegenerate(db, id)).toBe(false);
  });

  it('saves progress without reordering the list', async () => {
    const a = await studioRepo.create(db, artifact({ title: 'A' }), 100);
    await studioRepo.create(db, artifact({ title: 'B' }), 200);
    await studioRepo.saveState(db, a, { index: 3 });
    expect((await studioRepo.get(db, a))?.state).toEqual({ index: 3 });
    expect((await studioRepo.list(db)).map((s) => s.title)).toEqual(['B', 'A']);
    await studioRepo.rename(db, a, '  Renamed   A ', 300);
    expect((await studioRepo.list(db)).map((s) => s.title)).toEqual(['Renamed A', 'B']);
  });

  it('searches title, topic and content, treating % and _ literally', async () => {
    await studioRepo.create(db, artifact({ title: 'Glossary', kind: 'glossary', topic: 'Sampling', contentJson: '{"terms":["aliasing"]}' }), 1);
    await studioRepo.create(db, artifact({ title: '100% guide', topic: 'Misc', contentJson: '{}' }), 2);
    expect((await studioRepo.list(db, { query: 'aliasing' })).map((s) => s.title)).toEqual(['Glossary']);
    expect((await studioRepo.list(db, { query: 'sampl' })).map((s) => s.title)).toEqual(['Glossary']);
    expect((await studioRepo.list(db, { query: '100%' })).map((s) => s.title)).toEqual(['100% guide']);
    expect(await studioRepo.list(db, { query: '_' })).toEqual([]);
    expect((await studioRepo.list(db, { kind: 'glossary' })).length).toBe(1);
  });

  it('skips rows of a kind this version does not know', async () => {
    const id = await studioRepo.create(db, artifact());
    await db.runAsync("UPDATE studio_artifacts SET kind = 'future_kind' WHERE id = ?", [id]);
    expect(await studioRepo.list(db)).toEqual([]);
    expect(await studioRepo.get(db, id)).toBeNull();
  });

  it('stores questions asked during audio and recovers interrupted ones', async () => {
    const id = await studioRepo.create(db, artifact({ kind: 'audio' }));
    const q1 = await studioRepo.addQuestion(db, { artifactId: id, chapter: 1, segment: 2, question: '  What is aliasing? ' }, 10);
    const q2 = await studioRepo.addQuestion(db, { artifactId: id, chapter: 1, segment: 3, question: 'And Nyquist?' }, 20);
    await studioRepo.finishQuestion(db, q1, { answer: 'Folding.', status: 'complete', model: 'm' });
    await studioRepo.recoverInterrupted(db);
    const qs = await studioRepo.listQuestions(db, id);
    expect(qs.map((q) => [q.question, q.status, q.answer])).toEqual([
      ['What is aliasing?', 'complete', 'Folding.'],
      ['And Nyquist?', 'error', ''],
    ]);
    await studioRepo.removeQuestion(db, q2);
    expect(await studioRepo.listQuestions(db, id)).toHaveLength(1);
    await studioRepo.remove(db, id);
    expect(await db.getAllAsync('SELECT * FROM studio_questions')).toEqual([]);
  });
});

describe('sources and cache keys', () => {
  beforeEach(async () => {
    await db.runAsync(
      "INSERT INTO documents (id, title, file_name, file_path, mime_type, page_count, created_at, updated_at) VALUES ('d1', 'Book', 'b.pdf', 'documents/b.pdf', 'application/pdf', 3, 0, 0)",
    );
    await db.runAsync("INSERT INTO notebooks (id, title, created_at, updated_at) VALUES ('n1', 'Notes', 0, 0)");
    await db.runAsync("INSERT INTO notebook_pages (id, notebook_id, position, template, width, height, created_at, updated_at) VALUES ('p1', 'n1', 0, 'lined', 1000, 1414, 0, 5)");
    await db.runAsync("INSERT INTO notebook_pages (id, notebook_id, position, template, width, height, created_at, updated_at) VALUES ('p2', 'n1', 1, 'lined', 1000, 1414, 0, 7)");
  });

  it('reads page versions for notebook pages', async () => {
    const v = await studioRepo.pageVersions(db, ['p1', 'p2', 'gone']);
    expect([...v.entries()]).toEqual(expect.arrayContaining([['p1', 5], ['p2', 7]]));
    expect(v.has('gone')).toBe(false);
  });

  it('drops deleted documents, pages past the end and deleted notebook pages', async () => {
    const all = await studioRepo.presentSources(db, [
      { kind: 'document', documentId: 'd1', title: 'Book', pages: [0, 2, 5] },
      { kind: 'notebook', notebookId: 'n1', title: 'Notes', pageIds: ['p1', 'gone', 'p2'], pageNumbers: [1, 2, 3] },
      { kind: 'document', documentId: 'nope', title: 'Gone', pages: [0] },
    ]);
    expect(all.missing).toBe(3);
    expect(all.present).toEqual([
      { kind: 'document', documentId: 'd1', title: 'Book', pages: [0, 2] },
      { kind: 'notebook', notebookId: 'n1', title: 'Notes', pageIds: ['p1', 'p2'], pageNumbers: [1, 3] },
    ]);
    await db.runAsync("UPDATE documents SET deleted_at = 1 WHERE id = 'd1'");
    expect((await studioRepo.presentSources(db, [{ kind: 'document', documentId: 'd1', title: 'Book', pages: [0] }])).present).toEqual([]);
  });

  it('changes the cache key when a notebook page is edited', async () => {
    const inputs = { kind: 'guide' as const, topic: 'x', settings: DEFAULT_SETTINGS, conceptId: null, sources: [{ kind: 'notebook' as const, notebookId: 'n1', title: 'Notes', pageIds: ['p1'], pageNumbers: [1] }] };
    const before = inputsHash(inputs, await studioRepo.pageVersions(db, ['p1']));
    await db.runAsync("UPDATE notebook_pages SET updated_at = 9 WHERE id = 'p1'");
    const after = inputsHash(inputs, await studioRepo.pageVersions(db, ['p1']));
    expect(after).not.toBe(before);
  });
});
