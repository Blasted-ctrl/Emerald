/**
 * @jest-environment node
 */
import { classifyLevel, effectiveDelays, estimateConcept, levelRank, pKnown, type Evidence } from '@/features/knowledge/model';

import { DAY, T0, ev } from './helpers';

const level = (evidence: Evidence[], exposure = 0, p: number | null = pKnown(evidence)) => classifyLevel({ evidence, exposure, pKnown: p });

/** n independent successes of a kind spread a day apart, starting at `start`. */
const successes = (kind: Evidence['kind'], n: number, start = T0) =>
  Array.from({ length: n }, (_, i) => ev({ kind, occurredAt: start + i * DAY }));

describe('levels', () => {
  it('Unexplored: no evidence and no exposure, never described as weak', () => {
    const r = level([]);
    expect(r.level).toBe('unexplored');
    expect(r.reason).toMatch(/No evidence yet/);
    expect(r.reason).not.toMatch(/weak/i);
  });

  it('Introduced: exposure only, however much of it', () => {
    const r = level([], 40);
    expect(r.level).toBe('introduced');
    expect(r.reason).toMatch(/exposure/i);
  });

  it('Introduced: attempts without any success', () => {
    const r = level([ev({ outcome: 0 }), ev({ outcome: 0.5, occurredAt: T0 + 1 })]);
    expect(r.level).toBe('introduced');
    expect(r.reason).toMatch(/none successful/);
  });

  it('Recognized: a successful recall', () => {
    expect(level([ev({ kind: 'recall' })]).level).toBe('recognized');
  });

  it('Recognized: a procedure success with hints is not Applied', () => {
    const r = level([ev({ kind: 'procedure', hintsUsed: 1 })]);
    expect(r.level).toBe('recognized');
    expect(r.missing).toMatch(/Applied/);
  });

  it('Understood: a successful explanation, interpretation or model', () => {
    for (const kind of ['explanation', 'interpretation', 'modeling'] as const) {
      expect(level([ev({ kind })]).level).toBe('understood');
    }
  });

  it('Applied: an independent, hint-free procedure success', () => {
    expect(level([ev({ kind: 'procedure' })]).level).toBe('applied');
    expect(level([ev({ kind: 'strategy' })]).level).toBe('applied');
    expect(level([ev({ kind: 'procedure', independent: false })]).level).toBe('recognized');
  });

  it('Proficient: independent success in two kinds, little help, p(known) >= 0.7', () => {
    const evidence = [...successes('procedure', 2), ...successes('explanation', 2, T0 + 5 * DAY)];
    const r = level(evidence);
    expect(r.level).toBe('proficient');
    expect(r.missing).toMatch(/transfer/);
  });

  it('Proficient needs two kinds, not many of one', () => {
    const r = level(successes('procedure', 8));
    expect(r.level).toBe('applied');
    expect(r.missing).toMatch(/kind other than procedure/);
  });

  it('Proficient is blocked by heavy hint use', () => {
    const evidence = [
      ...successes('procedure', 2),
      ...successes('explanation', 2, T0 + 5 * DAY),
      ...Array.from({ length: 4 }, (_, i) => ev({ kind: 'procedure', hintsUsed: 2, occurredAt: T0 + (10 + i) * DAY })),
    ];
    const r = level(evidence);
    expect(r.level).toBe('applied');
    expect(r.missing).toMatch(/fewer attempts with help/);
  });

  it('Proficient is blocked by a low p(known)', () => {
    const evidence = [...successes('procedure', 1), ...successes('explanation', 1, T0 + DAY)];
    expect(level(evidence, 0, 0.5).level).toBe('applied');
  });

  it('Mastered: proficient plus independent transfer plus a success after 7 days', () => {
    const base = [...successes('procedure', 3), ...successes('explanation', 2, T0 + 3 * DAY)];
    const withTransfer = [...base, ev({ kind: 'transfer', occurredAt: T0 + 6 * DAY })];
    // Daily practice: no gap of 7 days yet.
    const notYet = level(withTransfer);
    expect(notYet.level).toBe('proficient');
    expect(notYet.missing).toMatch(/at least 7 days/);
    const retained = [...withTransfer, ev({ kind: 'procedure', occurredAt: T0 + 14 * DAY })];
    const r = level(retained);
    expect(r.level).toBe('mastered');
    expect(r.missing).toBeNull();
  });

  it('Mastered needs transfer: retention alone is not enough', () => {
    const evidence = [...successes('procedure', 3), ...successes('explanation', 2, T0 + 3 * DAY), ev({ kind: 'procedure', occurredAt: T0 + 20 * DAY })];
    const r = level(evidence);
    expect(r.level).toBe('proficient');
    expect(r.missing).toMatch(/transfer/);
  });

  it('a transfer success with hints does not count for Mastered', () => {
    const evidence = [
      ...successes('procedure', 3),
      ...successes('explanation', 2, T0 + 3 * DAY),
      ev({ kind: 'transfer', hintsUsed: 1, occurredAt: T0 + 6 * DAY }),
      ev({ kind: 'procedure', occurredAt: T0 + 20 * DAY }),
    ];
    expect(level(evidence).level).toBe('proficient');
  });

  it('uses a source delay (flashcard interval) for retention when present', () => {
    const delays = effectiveDelays([ev({ occurredAt: T0 }), ev({ occurredAt: T0 + DAY, delayDays: 12 }), ev({ occurredAt: T0 + 3 * DAY })]);
    expect([...delays.values()]).toEqual([null, 12, 2]);
  });

  it('levels are ordered', () => {
    expect(levelRank('unexplored')).toBeLessThan(levelRank('introduced'));
    expect(levelRank('proficient')).toBeLessThan(levelRank('mastered'));
  });

  it('estimateConcept combines level, p(known) and uncertainty', () => {
    const est = estimateConcept([ev({ kind: 'procedure' })], 3, T0);
    expect(est).toMatchObject({ level: 'applied', evidenceCount: 1, exposure: 3, lastEvidenceAt: T0, band: 'high' });
    expect(est.pKnown).toBeGreaterThan(0.2);
  });
});
