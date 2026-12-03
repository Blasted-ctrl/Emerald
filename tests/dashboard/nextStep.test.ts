/**
 * @jest-environment node
 */
import { planNextSteps, pickConcept, sentence, type NextStepInput, type StepConcept } from '@/features/dashboard/nextStep';
import { estimateConcept, type Evidence } from '@/features/knowledge/model';

import { DAY, T0, ev } from '../knowledge/helpers';

const NOW = T0 + 30 * DAY;
const est = (evidence: Evidence[], exposure = 0) => estimateConcept(evidence, exposure, NOW);
const concept = (id: string, name: string, evidence: Evidence[], exposure = 0, prerequisites: StepConcept['prerequisites'] = []): StepConcept => ({
  id,
  name,
  estimate: est(evidence, exposure),
  exposure,
  prerequisites,
});
const failing = (n: number) => Array.from({ length: n }, (_, i) => ev({ outcome: 0, occurredAt: T0 + i }));

const empty: NextStepInput = { now: NOW, cardsDue: 0, recall: [], dueMistakes: [], exams: [], concepts: [] };

describe('next steps on Home', () => {
  it('suggests nothing when nothing is due or weak', () => {
    expect(planNextSteps(empty)).toEqual([]);
  });

  it('orders mistakes, reviews, recall, exams, then concepts', () => {
    const steps = planNextSteps({
      ...empty,
      cardsDue: 12,
      recall: [{ notebookId: 'n1', title: 'Week 3', due: 2, firstPageIndex: 4 }],
      dueMistakes: [{ id: 'm1', problem: 'Sign error in the chain rule', conceptName: 'Derivatives' }],
      exams: [{ id: 'x1', title: 'Midterm', startsAt: NOW + 3 * DAY, courseName: 'Calculus' }],
      concepts: [concept('c1', 'Limits', failing(2))],
    });
    expect(steps.map((s) => s.kind)).toEqual(['mistake', 'review', 'recall', 'exam', 'concept']);
    expect(steps[1]!.title).toBe('Review 12 flashcards');
    expect(steps[2]!.params).toEqual({ recall: '1', page: '4' });
    expect(steps[3]!.reason).toMatch(/in 3 days/);
  });

  it('ignores exams that are past or far away', () => {
    const steps = planNextSteps({
      ...empty,
      exams: [
        { id: 'x0', title: 'Quiz', startsAt: NOW - DAY, courseName: 'C' },
        { id: 'x2', title: 'Final', startsAt: NOW + 40 * DAY, courseName: 'C' },
      ],
    });
    expect(steps).toEqual([]);
  });

  it('explains a concept suggestion with its estimate', () => {
    const [step] = planNextSteps({ ...empty, concepts: [concept('c1', 'Limits', failing(3))] });
    expect(step!.kind).toBe('concept');
    expect(step!.reason).toMatch(/Estimate \d+% from 3 attempts/);
    expect(step!.params).toEqual({ concept: 'c1', view: 'list' });
  });

  it('sends to a weak prerequisite first', () => {
    const prereq = { id: 'p1', name: 'Algebra', estimate: est(failing(3)) };
    const [step] = planNextSteps({ ...empty, concepts: [concept('c1', 'Derivatives', failing(2), 0, [prereq])] });
    expect(step!.title).toMatch(/prerequisite of Derivatives/);
    expect(step!.params?.concept).toBe('p1');
  });
});

describe('concept pick', () => {
  it('takes the weakest assessed concept, ties by name', () => {
    const a = concept('a', 'Beta', failing(2));
    const b = concept('b', 'Alpha', failing(2));
    expect(pickConcept([a, b])!.id).toBe('b');
  });

  it('falls back to the most exposed unassessed concept', () => {
    const strong = concept('s', 'Strong', Array.from({ length: 4 }, (_, i) => ev({ occurredAt: T0 + i * DAY })));
    const seen = concept('u', 'Seen', [], 3);
    const unseen = concept('z', 'Unseen', [], 0);
    expect(pickConcept([strong, seen, unseen])!.id).toBe('u');
    expect(pickConcept([strong, unseen])).toBeNull();
  });
});

describe('reason sentences', () => {
  it('closes, trims and clips free text', () => {
    expect(sentence('Sign error.')).toBe('Sign error.');
    expect(sentence('  Sign   error ')).toBe('Sign error.');
    expect(sentence('x'.repeat(80), 20)).toBe(`${'x'.repeat(19)}…`);
    expect(sentence('   ')).toBe('');
  });
});
