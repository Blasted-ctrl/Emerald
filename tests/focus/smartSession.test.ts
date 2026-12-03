/**
 * @jest-environment node
 */
import type { NextStepInput, StepConcept } from '@/features/dashboard/nextStep';
import { planGoal, planSession, SESSION_LENGTHS } from '@/features/focus/smartSession';
import { estimateConcept } from '@/features/knowledge/model';

import { DAY, T0, ev } from '../knowledge/helpers';

const NOW = T0 + 30 * DAY;
const weak: StepConcept = {
  id: 'c1',
  name: 'Series',
  estimate: estimateConcept([ev({ outcome: 0 }), ev({ outcome: 0, occurredAt: T0 + 1 })], 0, NOW),
  exposure: 0,
  prerequisites: [],
};
const empty: NextStepInput = { now: NOW, cardsDue: 0, recall: [], dueMistakes: [], exams: [], concepts: [] };
const busy: NextStepInput = {
  ...empty,
  cardsDue: 24,
  recall: [{ notebookId: 'n1', title: 'Week 3', due: 3, firstPageIndex: 0 }],
  dueMistakes: [{ id: 'm1', problem: 'Ratio test misuse', conceptName: 'Ratio test' }],
  exams: [{ id: 'x1', title: 'Midterm', startsAt: NOW + 5 * DAY, courseName: 'MATH 152' }],
  concepts: [weak],
};
const sum = (p: ReturnType<typeof planSession>) => p.blocks.reduce((s, b) => s + b.minutes, 0);

describe('smart sessions', () => {
  it('always adds up to the chosen length', () => {
    for (const m of SESSION_LENGTHS) {
      expect(sum(planSession(m, busy))).toBe(m);
      expect(sum(planSession(m, empty))).toBe(m);
    }
  });

  it('fills a 5 minute session with the single most urgent thing', () => {
    const p = planSession(5, busy);
    expect(p.blocks.map((b) => b.kind)).toEqual(['mistake']);
  });

  it('keeps time to reflect in sessions of 15 minutes or more', () => {
    expect(planSession(15, busy).blocks.at(-1)!.kind).toBe('reflect');
    expect(planSession(5, busy).blocks.some((b) => b.kind === 'reflect')).toBe(false);
  });

  it('follows the priority order and skips blocks that no longer fit', () => {
    const p = planSession(30, busy);
    // 28 working minutes: mistake 5, cards 12, recall 3, concept 8 (only 8 left).
    expect(p.blocks.map((b) => [b.kind, b.minutes])).toEqual([
      ['mistake', 5],
      ['review', 12],
      ['recall', 3],
      ['concept', 8],
      ['reflect', 2],
    ]);
  });

  it('reaches exam practice in a long session and gives leftover time to the longest block', () => {
    const p = planSession(60, busy);
    expect(p.blocks.map((b) => b.kind)).toEqual(['mistake', 'review', 'recall', 'concept', 'exam', 'reflect']);
    expect(p.blocks.find((b) => b.kind === 'exam')!.minutes).toBe(20 + (58 - 5 - 12 - 3 - 10 - 20));
  });

  it('suggests free study when nothing is due', () => {
    const p = planSession(15, empty);
    expect(p.blocks.map((b) => [b.kind, b.minutes])).toEqual([
      ['free', 13],
      ['reflect', 2],
    ]);
  });

  it('writes a short goal for the study log', () => {
    expect(planGoal(planSession(15, busy))).toMatch(/^Smart session: reassess a past mistake, review flashcards/);
  });
});

describe('manual override', () => {
  it('refills the plan when a block is skipped', () => {
    const p = planSession(5, busy, new Set(['mistake-m1']));
    expect(p.blocks.map((b) => [b.kind, b.minutes])).toEqual([['review', 5]]);
    expect(sum(planSession(30, busy, new Set(['cards', 'mistake-m1'])))).toBe(30);
  });
});
