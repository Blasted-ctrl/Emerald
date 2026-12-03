/**
 * @jest-environment node
 */
import { jobsRepo } from '@/database/repositories/jobs';
import { sourcesRepo } from '@/database/repositories/sources';
import { createSourceHandlers, GATE_WAIT_MS, JOB_KINDS, sweepSources, type SourceJobDeps } from '@/features/sources/jobs';
import { createJobRunner } from '@/services/jobs/runner';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';
import { addDocument, addNotebook } from './helpers';

let db: NodeSqlDatabase;
let t = 1_000_000;
beforeEach(async () => {
  db = await createTestDb();
  t = 1_000_000;
});

function setup(over: Partial<SourceJobDeps> = {}, prefs = { semanticSearch: false, readHandwriting: false }) {
  const embedCalls: string[][] = [];
  const deps: SourceJobDeps = {
    getDb: () => db,
    extractDocumentText: async () => 'indexed',
    embed: async (texts) => {
      embedCalls.push(texts);
      return { vectors: texts.map((_, i) => [1, i, 0.5]), model: 'emb-1', provider: 'openai', inputTokens: texts.length };
    },
    transcribe: async () => ({ text: 'Handwritten: Fourier series', confidence: 'medium', model: 'vision-1', inputTokens: 10, outputTokens: 5 }),
    gate: () => ({ ok: true }),
    prefs: () => prefs,
    now: () => t,
    ...over,
  };
  const runner = createJobRunner({ getDb: () => db, handlers: createSourceHandlers(deps), now: () => t, setTimer: () => null, clearTimer: () => undefined });
  const drain = async () => {
    let n = 0;
    while (await runner.runOnce()) n++;
    return n;
  };
  return { runner, drain, embedCalls, prefs };
}

describe('source sweep and indexing jobs', () => {
  it('queues changed items once, indexes them and then has nothing to do', async () => {
    await addDocument(db, 'Signals', ['The Laplace transform of a derivative.', 'Convolution in time is multiplication.']);
    await addNotebook(db, 'Lecture', ['Poles and zeros of the transfer function']);
    const { drain } = setup();

    expect((await sweepSources(db, { semanticSearch: false, readHandwriting: false }, t)).queued).toBe(2);
    // A second sweep before the jobs ran is deduped.
    expect((await sweepSources(db, { semanticSearch: false, readHandwriting: false }, t)).queued).toBe(0);
    expect(await drain()).toBe(2);
    expect((await sourcesRepo.list(db)).map((s) => s.title).sort()).toEqual(['Lecture', 'Signals']);
    expect((await sweepSources(db, { semanticSearch: false, readHandwriting: false }, t)).queued).toBe(0);
  });

  it('removes the source of a deleted item', async () => {
    const id = await addDocument(db, 'Old', ['Some text about entropy.']);
    const { drain } = setup();
    await sweepSources(db, { semanticSearch: false, readHandwriting: false }, t);
    await drain();
    await db.runAsync('UPDATE documents SET deleted_at = 1 WHERE id = ?', [id]);
    expect((await sweepSources(db, { semanticSearch: false, readHandwriting: false }, t)).removed).toBe(1);
    expect(await sourcesRepo.list(db)).toHaveLength(0);
  });

  it('extracts PDF text first when the document was never read', async () => {
    const id = await addDocument(db, 'Scan', []);
    await db.runAsync("UPDATE documents SET text_status = 'unknown' WHERE id = ?", [id]);
    const extracted: string[] = [];
    const { drain } = setup({
      extractDocumentText: async (docId) => {
        extracted.push(docId);
        await db.runAsync("INSERT INTO document_page_text (document_id, page_index, text) VALUES (?, 0, 'Recovered text about wavelets.')", [docId]);
        await db.runAsync("UPDATE documents SET text_status = 'indexed' WHERE id = ?", [docId]);
        return 'indexed';
      },
    });
    await sweepSources(db, { semanticSearch: false, readHandwriting: false }, t);
    await drain();
    expect(extracted).toEqual([id]);
    expect((await sourcesRepo.get(db, 'document', id))?.chunkCount).toBe(1);
  });

  it('computes embeddings only when semantic search is on, in batches, and pins the model', async () => {
    const pages = Array.from({ length: 3 }, (_, i) => `Page ${i} talks about sampling and aliasing in detail.`);
    await addDocument(db, 'Sampling', pages);
    const prefs = { semanticSearch: true, readHandwriting: false };
    const { drain, embedCalls } = setup({}, prefs);
    await sweepSources(db, prefs, t);
    await drain();
    expect(embedCalls.length).toBe(1);
    expect(embedCalls[0]).toHaveLength(3);
    expect(await sourcesRepo.sourcesNeedingEmbedding(db)).toEqual([]);
    const ids = (await sourcesRepo.list(db)).map((s) => s.id);
    expect(await sourcesRepo.embeddingModelFor(db, ids)).toEqual({ model: 'emb-1', provider: 'openai' });
  });

  it('waits without failing while the AI server cannot take the work', async () => {
    await addDocument(db, 'Optics', ['Snell law relates angles of refraction.']);
    const prefs = { semanticSearch: true, readHandwriting: false };
    const { drain } = setup({ gate: () => ({ ok: false, reason: 'Local only is on' }) }, prefs);
    await sweepSources(db, prefs, t);
    await drain();
    const [job] = await jobsRepo.list(db, { statuses: ['queued'] });
    expect(job).toMatchObject({ kind: JOB_KINDS.embed, attempts: 0, lastError: 'Local only is on', runAfter: t + GATE_WAIT_MS });
  });

  it('reads handwriting when turned on and makes it searchable', async () => {
    const { id: notebookId, pageId } = await addNotebook(db, 'Handwritten', []);
    for (let i = 0; i < 4; i++) {
      await db.runAsync(
        `INSERT INTO strokes (id, page_id, tool, color, width, opacity, points, min_x, min_y, max_x, max_y, z, created_at)
         VALUES (?, ?, 'pen', '#000', 2, 1, X'', 0, 0, 10, 10, ?, ?)`,
        [`s${i}`, pageId, i, i + 1],
      );
    }
    const prefs = { semanticSearch: false, readHandwriting: true };
    const { drain } = setup({}, prefs);
    await sweepSources(db, prefs, t);
    await drain();
    const source = await sourcesRepo.get(db, 'notebook', notebookId);
    expect(source).toMatchObject({ chunkCount: 1, origin: 'ai-transcript' });
    const hits = await sourcesRepo.lexicalSearch(db, [source!.id], ['fourier']);
    expect(hits.hits[0]).toMatchObject({ reliability: 'ai', pageId });
    // The transcript is current: nothing is queued again.
    expect((await sweepSources(db, prefs, t)).queued).toBe(0);
  });
});
