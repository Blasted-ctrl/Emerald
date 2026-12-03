/**
 * @jest-environment node
 */
import { notesLibraryRepo } from '@/database/repositories/notesLibrary';
import { sourcesRepo } from '@/database/repositories/sources';
import { indexItem, pageTypedText, planIndexing } from '@/features/sources/indexer';
import { bm25Scores, ftsQuery, queryTerms } from '@/features/sources/lexical';
import { chooseStrategy, packHash, POLICY } from '@/features/sources/policy';
import { features, fuseRanks, rerank, selectPassages, type Candidate } from '@/features/sources/ranking';
import { buildScopeContext, relatedContext, retrievePassages } from '@/features/sources/retrieve';
import { cosine, decodeVector, encodeVector } from '@/features/sources/vectors';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';
import { addDocument, addFolder, addNotebook } from './helpers';

const LAPLACE = [
  'The Laplace transform turns a differential equation into an algebraic equation in s. Linearity means the transform of a sum is the sum of transforms.',
  'Convolution theorem. The transform of a convolution is the product of the transforms. This is used to find impulse responses of systems.',
  'Partial fractions. To invert a rational function of s, split it into partial fractions and read each term from the table of transforms.',
];
const FOURIER = [
  'The Fourier series writes a periodic signal as a sum of sines and cosines with frequencies that are multiples of the fundamental.',
  'Gibbs phenomenon: near a jump the partial sums overshoot by about nine percent, however many terms are used.',
];

async function indexAll(db: NodeSqlDatabase) {
  const plan = await planIndexing(db);
  for (const t of plan.toIndex) await indexItem(db, t, 1_000);
  return plan;
}

function cand(id: string, over: Partial<Candidate> = {}): Candidate {
  return {
    id,
    sourceId: 's1',
    kind: 'document',
    refId: 'd1',
    title: 'Doc',
    pageIndex: 0,
    pageId: null,
    heading: null,
    text: 'text',
    tokens: 100,
    charStart: 0,
    charEnd: 100,
    origin: 'pdf-text',
    reliability: 'course',
    ...over,
  };
}

describe('lexical helpers', () => {
  it('drops stopwords and quotes terms for FTS', () => {
    expect(queryTerms('What is the Laplace transform of a convolution?')).toEqual(['laplace', 'transform', 'convolution']);
    expect(ftsQuery(['laplace', 'of"x', 'ab'])).toBe('"laplace"* OR "of""x"* OR "ab"');
  });

  it('BM25 prefers documents with more and rarer matching terms', () => {
    const docs = [
      { id: 'a', text: 'laplace transform laplace transform' },
      { id: 'b', text: 'transform of a signal' },
      { id: 'c', text: 'gibbs overshoot' },
    ];
    const s = bm25Scores(docs, ['laplace', 'transform'], 10);
    expect(s.get('a')!).toBeGreaterThan(s.get('b')!);
    expect(s.has('c')).toBe(false);
  });
});

describe('ranking', () => {
  it('fuses lexical and semantic ranks (reciprocal rank fusion)', () => {
    const fused = fuseRanks([cand('a', { lexical: 9 }), cand('b', { lexical: 5, semantic: 0.9 }), cand('c', { semantic: 0.8 })]);
    // b is ranked by both lists, so it wins.
    expect([...fused.entries()].sort((x, y) => y[1] - x[1])[0]![0]).toBe('b');
  });

  it('scores coverage, exact phrase, proximity and heading', () => {
    const f = features('the convolution theorem relates products', 'Convolution theorem', ['convolution', 'theorem'], ['convolution', 'theorem']);
    expect(f).toEqual({ coverage: 1, phrase: 1, proximity: 1, heading: 1 });
    const far = features('convolution is defined here and much later the theorem appears', null, ['convolution', 'theorem'], ['convolution', 'theorem']);
    expect(far.phrase).toBe(0);
    expect(far.proximity).toBeLessThan(0.5);
  });

  it('reranks a passage with all terms above one with a single repeated term', () => {
    const ranked = rerank(
      [cand('one', { text: 'transform transform transform transform', lexical: 10 }), cand('both', { text: 'the laplace transform', lexical: 9 })],
      ['laplace', 'transform'],
      'laplace transform',
    );
    expect(ranked[0]!.id).toBe('both');
  });

  it('selects within the token budget, skips overlapping passages and limits per page', () => {
    const ranked = rerank(
      [
        cand('a', { lexical: 10, charStart: 0, charEnd: 100, tokens: 50 }),
        cand('a-overlap', { lexical: 9, charStart: 20, charEnd: 110, tokens: 50 }),
        cand('b', { lexical: 8, charStart: 200, charEnd: 300, tokens: 50 }),
        cand('c', { lexical: 7, charStart: 400, charEnd: 500, tokens: 50 }),
        cand('d', { lexical: 6, pageIndex: 1, tokens: 500 }),
        cand('e', { lexical: 5, pageIndex: 2, tokens: 50 }),
      ],
      [],
      '',
    );
    const picked = selectPassages(ranked, { budgetTokens: 200, maxChunks: 10, maxPerPage: 2 }).map((p) => p.id);
    expect(picked).toEqual(['a', 'b', 'e']);
  });

  it('spreads picks over sources while others have candidates', () => {
    const ranked = rerank(
      [1, 2, 3, 4].map((i) => cand(`s1-${i}`, { lexical: 10 - i, pageIndex: i })).concat([cand('s2-1', { sourceId: 's2', lexical: 1 })]),
      [],
      '',
    );
    const picked = selectPassages(ranked, { budgetTokens: 10_000, maxChunks: 4, maxPerPage: 1 }).map((p) => p.id);
    expect(picked).toContain('s2-1');
    expect(picked).toHaveLength(4);
  });
});

describe('vectors', () => {
  it('round-trips Float32 vectors and computes cosine similarity', () => {
    const v = decodeVector(encodeVector([0.5, -1, 2]));
    expect([...v]).toEqual([0.5, -1, 2]);
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosine([1, 0], [1, 0, 0])).toBe(0);
  });
});

describe('indexing', () => {
  it('plans new and changed items and removes sources of trashed items', async () => {
    const db = await createTestDb();
    const doc = await addDocument(db, 'Laplace notes', LAPLACE);
    const nb = await addNotebook(db, 'Lecture 3', ['Convolution in the time domain is multiplication in s']);
    const first = await indexAll(db);
    expect(first.toIndex.map((t) => t.refId).sort()).toEqual([doc, nb.id].sort());
    expect((await planIndexing(db)).toIndex).toEqual([]);

    await notesLibraryRepo.trash(db, [{ kind: 'notebook', id: nb.id }]);
    const plan = await planIndexing(db);
    expect(plan.toRemove).toHaveLength(1);
    expect(await sourcesRepo.idsFor(db, { kind: 'all' })).toHaveLength(1);
  });

  it('reads typed notes top to bottom and marks them as the student\'s own', async () => {
    expect(pageTypedText([{ data: JSON.stringify({ x: 0, y: 200, text: 'second' }) }, { data: JSON.stringify({ x: 0, y: 10, text: 'first' }) }, { data: 'bad' }])).toBe(
      'first\n\nsecond',
    );
    const db = await createTestDb();
    const nb = await addNotebook(db, 'Lecture 3', ['Poles of the transfer function']);
    await indexItem(db, { kind: 'notebook', refId: nb.id });
    const src = await sourcesRepo.get(db, 'notebook', nb.id);
    expect(src).toMatchObject({ reliability: 'own', origin: 'typed-notes', chunkCount: 1 });
  });

  it('keeps embeddings of unchanged chunks when a source is re-indexed', async () => {
    const db = await createTestDb();
    const doc = await addDocument(db, 'Laplace notes', LAPLACE);
    const { sourceId } = await indexItem(db, { kind: 'document', refId: doc });
    const chunks = await sourcesRepo.chunksNeedingEmbedding(db, sourceId!, null);
    expect(chunks.length).toBe(3);
    await sourcesRepo.saveEmbeddings(
      db,
      chunks.map((c, i) => ({ chunkId: c.id, chunkHash: c.hash, vector: [i, 1] })),
      { model: 'm1', provider: 'openai' },
    );
    expect(await sourcesRepo.chunksNeedingEmbedding(db, sourceId!, 'm1')).toEqual([]);

    // Edit one page: only that chunk needs a new vector.
    await db.runAsync('UPDATE document_page_text SET text = ? WHERE document_id = ? AND page_index = 2', ['Partial fractions, revised.', doc]);
    const r = await indexItem(db, { kind: 'document', refId: doc });
    expect(r.status).toBe('updated');
    const stale = await sourcesRepo.chunksNeedingEmbedding(db, sourceId!, 'm1');
    expect(stale.map((c) => c.text)).toEqual(['Partial fractions, revised.']);
    // A different model needs every chunk again.
    expect(await sourcesRepo.chunksNeedingEmbedding(db, sourceId!, 'm2')).toHaveLength(3);
  });

  it('an unchanged item is not re-chunked', async () => {
    const db = await createTestDb();
    const doc = await addDocument(db, 'Laplace notes', LAPLACE);
    await indexItem(db, { kind: 'document', refId: doc });
    expect((await indexItem(db, { kind: 'document', refId: doc })).status).toBe('unchanged');
  });
});

describe('retrieval', () => {
  async function library() {
    const db = await createTestDb();
    await addFolder(db, 'signals');
    await addFolder(db, 'sub', 'signals');
    const laplace = await addDocument(db, 'Laplace notes', LAPLACE, { folderId: 'sub' });
    const fourier = await addDocument(db, 'Fourier notes', FOURIER, { folderId: 'signals' });
    const other = await addDocument(db, 'History essay', ['The industrial revolution changed transport and work.']);
    await indexAll(db);
    return { db, laplace, fourier, other };
  }

  it.each(['fts5', 'like'] as const)('finds the right page with %s and cites it', async (mode) => {
    const { db, laplace } = await library();
    expect(await sourcesRepo.lexicalMode(db)).toBe('fts5');
    if (mode === 'like') {
      // Force the fallback the web build uses.
      jest.spyOn(sourcesRepo, 'lexicalMode').mockResolvedValue('like');
    }
    const ids = await sourcesRepo.idsFor(db, { kind: 'all' });
    const r = await retrievePassages(db, ids, 'convolution theorem impulse response', { budgetTokens: 2000, maxChunks: 4, maxPerPage: 2 });
    expect(r.lexicalMode).toBe(mode);
    expect(r.groups[0]!.ref).toMatchObject({ n: 1, kind: 'document', refId: laplace, pageIndex: 1, title: 'Laplace notes', origin: 'pdf-text' });
    expect(r.groups.some((g) => g.ref.title === 'History essay')).toBe(false);
    jest.restoreAllMocks();
  });

  it('scopes to a folder including subfolders, and skips the trash', async () => {
    const { db, laplace, fourier } = await library();
    const ids = await sourcesRepo.idsFor(db, { kind: 'folder', id: 'signals' });
    const refs = (await Promise.all(ids.map((id) => sourcesRepo.byId(db, id)))).map((s) => s!.refId).sort();
    expect(refs).toEqual([laplace, fourier].sort());
    await notesLibraryRepo.trash(db, [{ kind: 'document', id: fourier }]);
    expect(await sourcesRepo.idsFor(db, { kind: 'folder', id: 'signals' })).toHaveLength(1);
  });

  it('adds semantic hits from stored vectors of the same model', async () => {
    const { db, fourier } = await library();
    const ids = await sourcesRepo.idsFor(db, { kind: 'all' });
    for (const id of ids) {
      const chunks = await sourcesRepo.chunksNeedingEmbedding(db, id, null);
      await sourcesRepo.saveEmbeddings(
        db,
        chunks.map((c) => ({ chunkId: c.id, chunkHash: c.hash, vector: c.text.includes('Gibbs') ? [1, 0, 0] : [0, 1, 0] })),
        { model: 'emb', provider: 'openai' },
      );
    }
    expect(await sourcesRepo.embeddingModelFor(db, ids)).toEqual({ model: 'emb', provider: 'openai' });
    // No shared words with the Gibbs passage: only the vector can find it.
    const r = await retrievePassages(db, ids, 'ringing overshoot at discontinuities', {
      budgetTokens: 2000,
      maxChunks: 3,
      maxPerPage: 1,
      queryVector: { vector: [0.9, 0.1, 0], model: 'emb' },
    });
    expect(r.semantic).toBe(true);
    expect(r.groups[0]!.ref).toMatchObject({ refId: fourier, pageIndex: 1 });
    // Vectors from another model are never compared.
    const other = await retrievePassages(db, ids, 'ringing overshoot at discontinuities', {
      budgetTokens: 2000,
      maxChunks: 3,
      maxPerPage: 1,
      queryVector: { vector: [0.9, 0.1, 0], model: 'other' },
    });
    expect(other.semantic).toBe(false);
  });

  it('related material only adds real matches', async () => {
    const { db } = await library();
    const ids = await sourcesRepo.idsFor(db, { kind: 'all' });
    expect((await relatedContext(db, { sourceIds: ids, query: 'zebra crossing', firstNumber: 2 })).refs).toEqual([]);
    const hit = await relatedContext(db, { sourceIds: ids, query: 'partial fractions', firstNumber: 2 });
    expect(hit.refs[0]).toMatchObject({ n: 2, pageIndex: 2 });
    expect(hit.text).toContain('[2] Laplace notes, page 3 (PDF text)');
  });
});

describe('cache versus retrieval policy', () => {
  it('chooses by size and stability', () => {
    const now = 100 * 60_000;
    expect(chooseStrategy({ totalTokens: 0, sourceCount: 0, lastChangedAt: 0 }, now).strategy).toBe('none');
    expect(chooseStrategy({ totalTokens: 500, sourceCount: 1, lastChangedAt: 0 }, now).strategy).toBe('cache');
    expect(chooseStrategy({ totalTokens: 500, sourceCount: 1, lastChangedAt: now - 60_000 }, now).strategy).toBe('full');
    expect(chooseStrategy({ totalTokens: POLICY.fullMaxTokens + 1, sourceCount: 3, lastChangedAt: 0 }, now).strategy).toBe('rag');
  });

  it('pack hash depends on every source and its content', () => {
    const a = packHash([
      { id: 'x', contentHash: '1' },
      { id: 'y', contentHash: '2' },
    ]);
    expect(a).toBe(
      packHash([
        { id: 'y', contentHash: '2' },
        { id: 'x', contentHash: '1' },
      ]),
    );
    expect(a).not.toBe(packHash([{ id: 'x', contentHash: '1' }]));
    expect(a).not.toBe(
      packHash([
        { id: 'x', contentHash: '1' },
        { id: 'y', contentHash: '3' },
      ]),
    );
  });

  it('caches a small stable scope, reuses it, and invalidates it when a source changes', async () => {
    const db = await createTestDb();
    const doc = await addDocument(db, 'Laplace notes', LAPLACE);
    await indexAll(db);
    const ids = await sourcesRepo.idsFor(db, { kind: 'document', id: doc });
    const later = Date.now() + POLICY.stableAfterMs + 1;

    const first = await buildScopeContext(db, { scopeKey: `document:${doc}`, sourceIds: ids, query: 'anything', now: later });
    expect(first).toMatchObject({ strategy: 'cache', cacheHit: false });
    expect(first.refs.map((r) => r.pageIndex)).toEqual([0, 1, 2]);
    expect(first.text).toContain('[1] Laplace notes, page 1 (PDF text)');

    const second = await buildScopeContext(db, { scopeKey: `document:${doc}`, sourceIds: ids, query: 'other', now: later });
    expect(second).toMatchObject({ strategy: 'cache', cacheHit: true, text: first.text });

    await db.runAsync('UPDATE document_page_text SET text = ? WHERE document_id = ? AND page_index = 0', ['Changed first page about s-domain.', doc]);
    await indexItem(db, { kind: 'document', refId: doc }, later);
    const third = await buildScopeContext(db, { scopeKey: `document:${doc}`, sourceIds: ids, query: 'x', now: later + POLICY.stableAfterMs + 1 });
    expect(third.cacheHit).toBe(false);
    expect(third.text).toContain('Changed first page');

    const metrics = await sourcesRepo.metrics(db, 0);
    expect(metrics).toMatchObject({ requests: 3, cacheRequests: 3, cacheHits: 1, sources: 1 });
  });

  it('uses retrieval for a large scope and logs it', async () => {
    const db = await createTestDb();
    const pages = Array.from({ length: 40 }, (_, i) => `${LAPLACE[i % 3]} Page ${i} adds detail ${'about systems '.repeat(40)}`);
    pages[17] = 'Region of convergence: the set of s for which the Laplace integral converges.';
    const doc = await addDocument(db, 'Big book', pages);
    await indexAll(db);
    const ids = await sourcesRepo.idsFor(db, { kind: 'document', id: doc });
    const ctx = await buildScopeContext(db, { scopeKey: `document:${doc}`, sourceIds: ids, query: 'region of convergence' });
    expect(ctx.strategy).toBe('rag');
    expect(ctx.refs[0]!.pageIndex).toBe(17);
    expect(ctx.tokens).toBeLessThanOrEqual(POLICY.ragBudgetTokens + 200);
    expect((await sourcesRepo.metrics(db, 0)).ragRequests).toBe(1);
  });
});
