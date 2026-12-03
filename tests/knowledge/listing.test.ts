/**
 * @jest-environment node
 */
import type { Mistake } from '@/database/repositories/knowledge';
import { migration006 } from '@/database/migrations/006_learning';
import { filterMistakes, groupByCourse, sortConcepts } from '@/features/knowledge/listing';
import { edgeSegment, estimateConcept } from '@/features/knowledge/model';
import type { ConceptView } from '@/features/knowledge/queries';

import { createTestDb } from '../helpers/nodeDb';
import { DAY, T0, ev } from './helpers';

function concept(name: string, over: Partial<ConceptView> = {}, evidence = [] as ReturnType<typeof ev>[]): ConceptView {
  return {
    id: name,
    courseId: null,
    topicId: null,
    name,
    description: '',
    domain: '',
    createdAt: T0,
    updatedAt: T0,
    courseName: null,
    courseColor: null,
    topicName: null,
    estimate: estimateConcept(evidence, 0, T0),
    mistakeCount: 0,
    openMistakeCount: 0,
    ...over,
  };
}

describe('concept list ordering', () => {
  const none = concept('Alpha');
  const low = concept('Beta', {}, [ev({ outcome: 0 })]);
  const high = concept('Gamma', {}, [ev({ kind: 'procedure' }), ev({ kind: 'procedure', occurredAt: T0 + DAY })]);

  it('sorts concepts without evidence after the lowest estimate (unassessed is not weak)', () => {
    expect(sortConcepts([none, low, high], 'p').map((c) => c.name)).toEqual(['Gamma', 'Beta', 'Alpha']);
    expect(sortConcepts([none, low, high], 'recent').map((c) => c.name)).toEqual(['Gamma', 'Beta', 'Alpha']);
  });

  it('sorts by level, evidence and name', () => {
    expect(sortConcepts([none, low, high], 'level').map((c) => c.name)).toEqual(['Gamma', 'Beta', 'Alpha']);
    expect(sortConcepts([high, low, none], 'name').map((c) => c.name)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(sortConcepts([none, low, high], 'evidence').map((c) => c.name)).toEqual(['Gamma', 'Beta', 'Alpha']);
  });

  it('groups by course with unfiled last', () => {
    const groups = groupByCourse([
      concept('A'),
      concept('B', { courseId: 'p', courseName: 'Physics' }),
      concept('C', { courseId: 'm', courseName: 'Maths' }),
    ]);
    expect(groups.map((g) => g.title)).toEqual(['Maths', 'Physics', 'No course']);
  });
});

describe('mistake filters', () => {
  const m = (id: string, status: Mistake['status'], nextReviewAt: number | null) => ({ id, status, nextReviewAt }) as Mistake;
  const list = [m('a', 'suspected', T0 - DAY), m('b', 'verified', T0 + DAY), m('c', 'resolved', T0 - DAY), m('d', 'rejected', null)];

  it('filters open, due and by status', () => {
    expect(filterMistakes(list, 'open', T0).map((x) => x.id)).toEqual(['a', 'b']);
    expect(filterMistakes(list, 'due', T0).map((x) => x.id)).toEqual(['a']);
    expect(filterMistakes(list, 'resolved', T0).map((x) => x.id)).toEqual(['c']);
    expect(filterMistakes(list, 'all', T0)).toHaveLength(4);
  });
});

describe('graph geometry', () => {
  it('stops lines at node edges and points arrows at the target', () => {
    const s = edgeSegment({ x: 0, y: 0 }, { x: 100, y: 0 }, 10, true, 8);
    expect(s).toMatchObject({ x1: 10, y1: 0, x2: 80, y2: 0 });
    expect(s.arrow).toBe('88,0 80,4 80,-4');
    expect(edgeSegment({ x: 0, y: 0 }, { x: 100, y: 0 }, 10, false).arrow).toBeNull();
  });
});

describe('migration 006', () => {
  it('can run again on a database that already has it (safe to renumber)', async () => {
    const db = await createTestDb();
    await expect(db.execAsync(migration006)).resolves.toBeUndefined();
  });

  it('enforces the edge type and status checks', async () => {
    const db = await createTestDb();
    await db.runAsync("INSERT INTO concepts (id, name, created_at, updated_at) VALUES ('a', 'A', 0, 0), ('b', 'B', 0, 0)");
    await expect(
      db.runAsync("INSERT INTO concept_edges (id, from_id, to_id, type, explanation, created_at, updated_at) VALUES ('e', 'a', 'b', 'similar_to', 'x', 0, 0)"),
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.runAsync("INSERT INTO concept_edges (id, from_id, to_id, type, explanation, created_at, updated_at) VALUES ('e', 'a', 'b', 'prerequisite_of', '  ', 0, 0)"),
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.runAsync(
        "INSERT INTO learning_evidence (id, concept_id, source_kind, occurred_at, outcome, kind, created_at) VALUES ('x', 'a', 'self_check', 0, 1.5, 'recall', 0)",
      ),
    ).rejects.toThrow(/CHECK/);
  });
});
