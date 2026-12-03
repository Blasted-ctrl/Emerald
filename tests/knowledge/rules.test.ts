/**
 * @jest-environment node
 */
import {
  allowedTransitions,
  createsPrerequisiteCycle,
  edgeProblem,
  estimateConcept,
  findResolvingEvidence,
  hitTest,
  LAYOUT_PADDING,
  layoutGraph,
  nextChallenge,
  normalizeEdge,
  seededRandom,
  type Evidence,
} from '@/features/knowledge/model';

import { DAY, T0, ev } from './helpers';

describe('connections', () => {
  const base = { fromId: 'a', toId: 'b', type: 'prerequisite_of' as const, confidence: 0.7 };

  it('requires a real explanation', () => {
    expect(edgeProblem({ ...base, explanation: '' })).toMatch(/Explain/);
    expect(edgeProblem({ ...base, explanation: 'related' })).toMatch(/not only that they are related/);
    expect(edgeProblem({ ...base, explanation: 'Similar.' })).toMatch(/not only/);
    expect(edgeProblem({ ...base, explanation: 'uses limits' })).toMatch(/fuller explanation/);
    expect(edgeProblem({ ...base, explanation: 'The derivative is defined as a limit of difference quotients.' })).toBeNull();
  });

  it('rejects self-links and bad confidence', () => {
    const explanation = 'The derivative is defined as a limit of difference quotients.';
    expect(edgeProblem({ ...base, toId: 'a', explanation })).toMatch(/itself/);
    expect(edgeProblem({ ...base, confidence: 1.5, explanation })).toMatch(/Confidence/);
  });

  it('stores symmetric types in one direction only', () => {
    expect(normalizeEdge({ fromId: 'z', toId: 'a', type: 'commonly_confused_with' })).toMatchObject({ fromId: 'a', toId: 'z' });
    expect(normalizeEdge({ fromId: 'z', toId: 'a', type: 'prerequisite_of' })).toMatchObject({ fromId: 'z', toId: 'a' });
  });

  it('detects prerequisite cycles', () => {
    const edges = [
      { fromId: 'a', toId: 'b' },
      { fromId: 'b', toId: 'c' },
    ];
    expect(createsPrerequisiteCycle(edges, 'c', 'a')).toBe(true);
    expect(createsPrerequisiteCycle(edges, 'a', 'c')).toBe(false);
  });
});

describe('mistake resolution', () => {
  const mistake = { occurredAt: T0, createdAt: T0, nextReviewAt: T0 + 7 * DAY, sourceKind: 'exam_answer', sourceId: 'ans1' };
  const later = (over: Partial<Evidence> = {}) => ev({ kind: 'procedure', occurredAt: T0 + 8 * DAY, ...over });

  it('is resolved by a later independent success on a new problem', () => {
    const r = findResolvingEvidence(mistake, [later()]);
    expect(r.ok).toBe(true);
  });

  it('is not resolved before the reassessment date (no immediate repeat)', () => {
    expect(findResolvingEvidence(mistake, [later({ occurredAt: T0 + 2 * DAY })]).ok).toBe(false);
    const unscheduled = { ...mistake, nextReviewAt: null };
    expect(findResolvingEvidence(unscheduled, [later({ occurredAt: T0 + DAY / 2 })]).ok).toBe(false);
    expect(findResolvingEvidence(unscheduled, [later({ occurredAt: T0 + 2 * DAY })]).ok).toBe(true);
  });

  it('is not resolved by hints, help, partial success or flashcards', () => {
    expect(findResolvingEvidence(mistake, [later({ hintsUsed: 1 })]).ok).toBe(false);
    expect(findResolvingEvidence(mistake, [later({ independent: false })]).ok).toBe(false);
    expect(findResolvingEvidence(mistake, [later({ outcome: 0.6 })]).ok).toBe(false);
    const r = findResolvingEvidence(mistake, [later({ sourceKind: 'flashcard_review', kind: 'recall' })]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/does not count/);
  });

  it('is not resolved by the original answer itself', () => {
    expect(findResolvingEvidence(mistake, [later({ sourceKind: 'exam_answer', sourceId: 'ans1' })]).ok).toBe(false);
    expect(findResolvingEvidence(mistake, [later({ sourceKind: 'exam_answer', sourceId: 'ans2' })]).ok).toBe(true);
  });

  it('allows only sensible status changes', () => {
    expect(allowedTransitions('rejected')).toEqual(['suspected']);
    expect(allowedTransitions('suspected')).toContain('verified');
    expect(allowedTransitions('resolved')).toEqual(['verified']);
  });
});

describe('next challenge', () => {
  const est = (evidence: Evidence[], exposure = 0) => estimateConcept(evidence, exposure, T0 + 30 * DAY);

  it('suggests the weakest prerequisite that has evidence', () => {
    const weak = { id: 'p1', name: 'Limits', estimate: est([ev({ outcome: 0 }), ev({ outcome: 0, occurredAt: T0 + 1 })]) };
    const weaker = { id: 'p2', name: 'Algebra', estimate: est([ev({ outcome: 0 }), ev({ outcome: 0, occurredAt: T0 + 1 }), ev({ outcome: 0, occurredAt: T0 + 2 })]) };
    const unassessed = { id: 'p3', name: 'Functions', estimate: est([]) };
    const r = nextChallenge({ name: 'Derivatives', estimate: est([]) }, [weak, unassessed, weaker], T0);
    expect(r).toMatchObject({ type: 'prerequisite', conceptId: 'p2' });
  });

  it('does not treat unassessed prerequisites as weak', () => {
    const r = nextChallenge({ name: 'Derivatives', estimate: est([]) }, [{ id: 'p3', name: 'Functions', estimate: est([]) }], T0);
    expect(r).toMatchObject({ type: 'evidence', kind: 'recall' });
  });

  it('asks for the next level’s missing evidence', () => {
    expect(nextChallenge({ name: 'X', estimate: est([ev()]) }, [], T0)).toMatchObject({ kind: 'explanation' });
    expect(nextChallenge({ name: 'X', estimate: est([ev({ kind: 'explanation' })]) }, [], T0)).toMatchObject({ kind: 'procedure' });
    expect(nextChallenge({ name: 'X', estimate: est([ev({ kind: 'procedure' })]) }, [], T0)).toMatchObject({ kind: 'explanation' });
    const proficient = est([
      ...Array.from({ length: 3 }, (_, i) => ev({ kind: 'procedure', occurredAt: T0 + i * DAY })),
      ...Array.from({ length: 2 }, (_, i) => ev({ kind: 'explanation', occurredAt: T0 + (3 + i) * DAY })),
    ]);
    expect(proficient.level).toBe('proficient');
    expect(nextChallenge({ name: 'X', estimate: proficient }, [], T0)).toMatchObject({ kind: 'transfer' });
  });
});

describe('graph layout', () => {
  const nodes = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, group: i < 6 ? 'math' : 'physics' }));
  const edges = [
    { from: 'n0', to: 'n1' },
    { from: 'n1', to: 'n2' },
    { from: 'n2', to: 'n7' },
  ];

  it('is deterministic', () => {
    const a = layoutGraph(nodes, edges);
    const b = layoutGraph([...nodes].reverse(), edges);
    expect([...a.positions.entries()].sort()).toEqual([...b.positions.entries()].sort());
    expect(seededRandom(42)()).toBe(seededRandom(42)());
  });

  it('produces finite, separated positions inside the bounds', () => {
    const { positions, width, height } = layoutGraph(nodes, edges);
    const pts = [...positions.values()];
    expect(pts).toHaveLength(12);
    for (const p of pts) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(width);
      expect(p.y).toBeLessThanOrEqual(height);
    }
    let minD = Infinity;
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) minD = Math.min(minD, Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.y - pts[j]!.y));
    expect(minD).toBeGreaterThan(30);
  });

  it('handles empty and single graphs', () => {
    expect(layoutGraph([], []).positions.size).toBe(0);
    expect(layoutGraph([{ id: 'x', group: null }], []).positions.get('x')).toEqual({ x: LAYOUT_PADDING, y: LAYOUT_PADDING });
  });

  it('hit-tests the nearest node within a radius', () => {
    const positions = new Map([
      ['a', { x: 0, y: 0 }],
      ['b', { x: 30, y: 0 }],
    ]);
    expect(hitTest(positions, 20, 0, 22)).toBe('b');
    expect(hitTest(positions, 100, 100, 22)).toBeNull();
  });
});
