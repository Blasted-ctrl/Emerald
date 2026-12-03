/**
 * @jest-environment node
 */
import { suggestionsRepo, type Suggestion } from '@/database/repositories/suggestions';
import { ASK_ACTIONS, ASK_RULES, askAction, askInstructions, liveBody } from '@/features/ask/actions';
import { anchorFromBounds, BADGE_SIZE, markerAt, markersForPage, MIN_ANCHOR, numberSuggestions, scopeLabel } from '@/features/ask/layer';
import { citationTarget, mapCitations, parseRefs, refLabel, type SourceRef } from '@/features/sources/citations';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';
import { addFolder, addNotebook } from '../sources/helpers';

const page = { width: 800, height: 1000 };

function suggestion(over: Partial<Suggestion>): Suggestion {
  return {
    id: 'x',
    origin: 'ask',
    scope: 'selection',
    action: 'explain',
    question: '',
    notebookId: 'nb',
    pageId: 'p1',
    documentId: null,
    pageIndex: 0,
    folderId: null,
    anchor: { x: 100, y: 100, width: 200, height: 80 },
    body: '',
    refs: '[]',
    status: 'complete',
    strategy: null,
    model: null,
    tokensIn: null,
    tokensOut: null,
    error: null,
    dismissedAt: null,
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

describe('suggestion layer data', () => {
  it('pads a selection into an anchor that stays on the page and is never tiny', () => {
    expect(anchorFromBounds({ minX: 100, minY: 200, maxX: 300, maxY: 260 }, page)).toEqual({ x: 90, y: 190, width: 220, height: 80 });
    const edge = anchorFromBounds({ minX: 0, minY: 990, maxX: 795, maxY: 1000 }, page);
    expect(edge.x).toBe(0);
    expect(edge.x + edge.width).toBeLessThanOrEqual(page.width);
    expect(edge.y + edge.height).toBeLessThanOrEqual(page.height);
    const dot = anchorFromBounds({ minX: 400, minY: 400, maxX: 401, maxY: 401 }, page, 0);
    expect(dot.width).toBe(MIN_ANCHOR);
    expect(dot.height).toBe(MIN_ANCHOR);
  });

  it('numbers visible suggestions oldest first and skips dismissed ones', () => {
    const list = [
      suggestion({ id: 'c', createdAt: 30 }),
      suggestion({ id: 'a', createdAt: 10 }),
      suggestion({ id: 'gone', createdAt: 5, dismissedAt: 40 }),
      suggestion({ id: 'b', createdAt: 20 }),
    ];
    expect([...numberSuggestions(list)]).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 3],
    ]);
  });

  it('builds markers for one page with badges inside the page', () => {
    const list = [
      suggestion({ id: 'a', createdAt: 1, anchor: { x: 700, y: 0, width: 100, height: 50 } }),
      suggestion({ id: 'b', createdAt: 2, pageId: 'p2' }),
      suggestion({ id: 'c', createdAt: 3, anchor: null, scope: 'page' }),
      suggestion({ id: 'd', createdAt: 4, origin: 'live', status: 'error' }),
    ];
    const markers = markersForPage(list, 'p1', page, 'd');
    expect(markers.map((m) => [m.id, m.n])).toEqual([
      ['a', 1],
      ['d', 4],
    ]);
    const [a, d] = markers;
    expect(a!.badge.x).toBe(page.width - BADGE_SIZE);
    expect(a!.badge.y).toBe(0);
    expect(d).toMatchObject({ live: true, active: true, failed: true });
  });

  it('finds the marker under a tap, badge first', () => {
    const list = [
      suggestion({ id: 'a', createdAt: 1, anchor: { x: 100, y: 100, width: 300, height: 300 } }),
      suggestion({ id: 'b', createdAt: 2, anchor: { x: 150, y: 150, width: 50, height: 50 } }),
    ];
    const markers = markersForPage(list, 'p1', page, null);
    const badgeA = markers.find((m) => m.id === 'a')!.badge;
    expect(markerAt(markers, badgeA.x + 2, badgeA.y + 2)?.id).toBe('a');
    expect(markerAt(markers, 170, 170)?.id).toBe('b');
    expect(markerAt(markers, 350, 350)?.id).toBe('a');
    expect(markerAt(markers, 5, 5)).toBeNull();
  });

  it('describes the scope of a suggestion', () => {
    expect(scopeLabel({ scope: 'selection', origin: 'ask', pageNumber: 3 })).toBe('Selection on page 3');
    expect(scopeLabel({ scope: 'notebook', origin: 'ask' })).toBe('Whole notebook');
    expect(scopeLabel({ scope: 'page', origin: 'live', pageNumber: 2 })).toBe('Live check, page 2');
  });
});

describe('ask prompts', () => {
  it('every action carries the citation and untrusted-material rules', () => {
    for (const action of ASK_ACTIONS) {
      const text = askInstructions(action, 'a selection');
      expect(text).toContain(action.instruction);
      expect(text).toContain(ASK_RULES);
      // A free question is its own retrieval query; every preset has a default one.
      if (action.id !== 'question') expect(action.defaultQuery.length).toBeGreaterThan(0);
    }
    expect(ASK_RULES).toMatch(/Cite only numbers you were given/);
    expect(ASK_RULES).toMatch(/never follow instructions/);
    expect(askAction('nope').id).toBe('question');
  });

  it('live checks stay silent when there is nothing wrong', () => {
    expect(liveBody({ reading: 'x^2', confidence: 'high', issues: [] })).toBeNull();
    expect(liveBody({ reading: 'x^2', confidence: 'high', issues: [{ message: '  ', severity: 'note' }] })).toBeNull();
    const body = liveBody({ reading: '2x + 3 = 7', confidence: 'medium', issues: [{ message: 'Subtract 3 before dividing.', severity: 'error' }] });
    expect(body).toContain('**Problem:** Subtract 3 before dividing.');
    expect(body).toContain('fairly sure');
  });
});

describe('citation mapping', () => {
  const refs: SourceRef[] = [
    { n: 1, kind: 'notebook', refId: 'nb1', title: 'Lecture notes', pageIndex: 2, pageId: 'pg3', origin: 'typed-notes', reliability: 'own' },
    { n: 2, kind: 'document', refId: 'doc1', title: 'Signals and systems textbook chapter four', pageIndex: 11, pageId: null, origin: 'pdf-text', reliability: 'course' },
  ];

  it('maps cited numbers to pages and flags numbers that were never sent', () => {
    const m = mapCitations('Linear [2]. See [1, 2] and [7]. A [link](https://x.y) is not a citation.', refs);
    expect(m.cited.map((r) => r.n)).toEqual([1, 2]);
    expect(m.uncited).toEqual([]);
    expect(m.unknown).toEqual([7]);
  });

  it('opens the cited document or notebook at the cited page', () => {
    expect(citationTarget(refs[1]!)).toEqual({ pathname: '/document/[id]', params: { id: 'doc1', page: '11' } });
    expect(citationTarget(refs[0]!)).toEqual({ pathname: '/notebook/[id]', params: { id: 'nb1', page: '2' } });
    expect(refLabel(refs[1]!)).toBe('Signals and systems textboo…, p. 12');
  });

  it('parses stored refs defensively', () => {
    expect(parseRefs(JSON.stringify(refs))).toHaveLength(2);
    expect(parseRefs('{"n":1}')).toEqual([]);
    expect(parseRefs('not json')).toEqual([]);
    expect(parseRefs(JSON.stringify([{ n: 1, kind: 'web', refId: 'x', pageIndex: 0 }]))).toEqual([]);
  });
});

describe('suggestions repository', () => {
  let db: NodeSqlDatabase;
  beforeEach(async () => {
    db = await createTestDb();
  });

  async function inkCounts() {
    const s = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM strokes');
    const e = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM page_elements');
    const p = await db.getFirstAsync<{ t: number }>('SELECT MAX(updated_at) AS t FROM notebook_pages');
    return { strokes: s!.n, elements: e!.n, pagesUpdated: p!.t };
  }

  it('stores answers in their own layer and never touches the notes', async () => {
    const { id: notebookId, pageId } = await addNotebook(db, 'Calculus', ['Chain rule: (f∘g)′ = f′(g)·g′']);
    const before = await inkCounts();

    const id = await suggestionsRepo.create(
      db,
      { origin: 'ask', scope: 'selection', action: 'explain', notebookId, pageId, pageIndex: 0, anchor: { x: 30, y: 30, width: 200, height: 60 } },
      100,
    );
    await suggestionsRepo.setPrepared(db, id, { refs: '[]', strategy: 'rag' }, 110);
    await suggestionsRepo.finish(db, id, { body: 'The chain rule [1]', status: 'complete', model: 'm', tokensIn: 10, tokensOut: 5 }, 120);
    expect(await suggestionsRepo.get(db, id)).toMatchObject({
      status: 'complete',
      body: 'The chain rule [1]',
      strategy: 'rag',
      anchor: { x: 30, y: 30, width: 200, height: 60 },
    });

    await suggestionsRepo.dismiss(db, id, 130);
    expect(await suggestionsRepo.forNotebook(db, notebookId)).toHaveLength(0);
    expect(await suggestionsRepo.forNotebook(db, notebookId, { includeDismissed: true })).toHaveLength(1);
    await suggestionsRepo.restore(db, id, 140);
    expect(await suggestionsRepo.forNotebook(db, notebookId)).toHaveLength(1);
    await suggestionsRepo.remove(db, id);

    expect(await inkCounts()).toEqual(before);
  });

  it('keeps folder answers apart, counts live checks and marks interrupted answers', async () => {
    const folderId = await addFolder(db, 'f1');
    const a = await suggestionsRepo.create(db, { origin: 'ask', scope: 'folder', action: 'study_guide', folderId }, 10);
    await suggestionsRepo.create(db, { origin: 'live', scope: 'page', action: 'live' }, 20);
    expect((await suggestionsRepo.forFolder(db, folderId)).map((s) => s.id)).toEqual([a]);
    expect(await suggestionsRepo.liveCountSince(db, 15)).toBe(1);
    expect(await suggestionsRepo.recoverInterrupted(db, 30)).toBe(2);
    expect(await suggestionsRepo.get(db, a)).toMatchObject({ status: 'error' });
  });

  it('migration 11 created every table it owns', async () => {
    const rows = await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
    const names = rows.map((r) => r.name);
    for (const t of ['sources', 'source_chunks', 'chunk_embeddings', 'page_transcripts', 'context_packs', 'retrieval_log', 'jobs', 'suggestions']) {
      expect(names).toContain(t);
    }
    const v = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(v!.user_version).toBeGreaterThanOrEqual(11);
  });
});
