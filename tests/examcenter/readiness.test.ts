/**
 * @jest-environment node
 */
import { coursesRepo } from '@/database/repositories/courses';
import { examPlansRepo, parseRequirementLines, validatePlan } from '@/database/repositories/examPlans';
import { examsRepo } from '@/database/repositories/exams';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { buildScope } from '@/features/examcenter/queries';
import {
  computeReadiness,
  conceptInterval,
  confidenceFor,
  describeReadiness,
  estimateBand,
  finalRevision,
  missingEvidence,
  objectiveStages,
  prioritize,
  priorityMatrix,
  type Importance,
  type ScopeConcept,
} from '@/features/examcenter/readiness';
import { estimateConcept, type Evidence } from '@/features/knowledge/model';
import { assembleKnowledge } from '@/features/knowledge/queries';

import { createTestDb } from '../helpers/nodeDb';
import { DAY, ev, T0 } from '../knowledge/helpers';

function concept(name: string, evidence: Evidence[], over: Partial<ScopeConcept> = {}): ScopeConcept {
  const list = evidence.map((e) => ({ ...e, conceptId: name }));
  return {
    id: name,
    name,
    importance: 2,
    estimate: estimateConcept(list, 0, T0),
    evidence: list,
    openMistakes: 0,
    weakPrerequisites: [],
    untracked: false,
    ...over,
  };
}

const successes = (n: number, kind: Evidence['kind'] = 'procedure') => Array.from({ length: n }, (_, i) => ev({ kind, occurredAt: T0 - i * 3600_000 }));
const failures = (n: number) => Array.from({ length: n }, (_, i) => ev({ kind: 'procedure', outcome: 0, occurredAt: T0 - i * 3600_000 }));

describe('readiness', () => {
  it('has no estimate without evidence: unassessed is unknown, not weak', () => {
    const r = computeReadiness([concept('A', []), concept('B', [])], T0);
    expect(r.range).toBeNull();
    expect(r.confidence).toBe('none');
    expect(r.coverage).toBe(0);
    expect(describeReadiness(r)).toMatch(/no estimate/);
    expect(describeReadiness(r)).toMatch(/not the same as weak/);
    expect(r.missing.map((m) => m.kind)).toEqual(['none', 'none']);
  });

  it('gives an unassessed concept the whole [0, 1] interval and an assessed one a narrower one', () => {
    expect(conceptInterval(estimateConcept([], 0, T0))).toEqual({ low: 0, high: 1 });
    const strong = concept('A', successes(20));
    const i = conceptInterval(strong.estimate);
    expect(i.high - i.low).toBeLessThan(0.3);
    expect(i.low).toBeGreaterThan(0.6);
  });

  it('widens the range when concepts lack evidence and narrows it as evidence comes in', () => {
    const partial = computeReadiness([concept('A', successes(20)), concept('B', [])], T0);
    const full = computeReadiness([concept('A', successes(20)), concept('B', successes(20))], T0);
    expect(partial.range!.high - partial.range!.low).toBeGreaterThan(full.range!.high - full.range!.low);
    expect(partial.coverage).toBe(0.5);
    expect(full.coverage).toBe(1);
    expect(full.confidence).toBe('fair');
    expect(partial.confidence).not.toBe('fair');
    // Unknown is not weak: the unassessed concept does not drag the upper bound down to the known one.
    expect(partial.range!.high).toBeGreaterThan(full.range!.low);
  });

  it('weights intervals by importance', () => {
    const strong = concept('Strong', successes(20), { importance: 3 });
    const weak = concept('Weak', failures(20), { importance: 1 });
    const r = computeReadiness([strong, weak], T0);
    const flipped = computeReadiness([{ ...strong, importance: 1 }, { ...weak, importance: 3 }], T0);
    expect(r.range!.low).toBeGreaterThan(flipped.range!.low);
    expect(r.assessedRange).toEqual(r.range);
  });

  it('never phrases readiness as a grade', () => {
    const text = describeReadiness(computeReadiness([concept('A', successes(5)), concept('B', [])], T0));
    expect(text).toMatch(/of the exam's concepts are likely known/);
    expect(text).not.toMatch(/grade|score|pass/i);
  });

  it('maps range width to confidence', () => {
    expect(confidenceFor(null)).toBe('none');
    expect(confidenceFor({ low: 0.5, high: 0.6 })).toBe('fair');
    expect(confidenceFor({ low: 0.3, high: 0.7 })).toBe('moderate');
    expect(confidenceFor({ low: 0.1, high: 0.9 })).toBe('low');
  });

  it('lists the evidence each concept is missing, most important first', () => {
    const items = [
      concept('Recall only', [ev({ kind: 'recall' })]),
      concept('Helped', [ev({ kind: 'procedure', independent: false })]),
      concept('Old', [ev({ kind: 'procedure', occurredAt: T0 - 30 * DAY })]),
      concept('Key', successes(3), { importance: 3 }),
      concept('Topic', [], { untracked: true, id: 'topic:x' }),
    ];
    const missing = missingEvidence(items, T0);
    expect(missing[0]).toMatchObject({ name: 'Key', kind: 'transfer' });
    expect(missing.map((m) => `${m.name}:${m.kind}`)).toEqual(['Key:transfer', 'Topic:untracked', 'Helped:independent', 'Recall only:application', 'Old:recent']);
    expect(missing.find((m) => m.kind === 'recent')!.text).toMatch(/30 days ago/);
  });
});

describe('priorities and matrix', () => {
  it('ranks by weakness, coverage, prerequisites, overdue review, help and mistakes, scaled by importance', () => {
    const items = [
      concept('Strong', successes(10)),
      concept('Weak', failures(4)),
      concept('Unknown', []),
      concept('Weak but minor', failures(4), { importance: 1 }),
      concept('Blocked', successes(10), { weakPrerequisites: [{ id: 'p', name: 'Limits', pKnown: 0.3 }], openMistakes: 2 }),
    ];
    const p = prioritize(items, T0);
    expect(p[p.length - 1]!.name).toBe('Strong');
    expect(p.findIndex((x) => x.name === 'Weak')).toBeLessThan(p.findIndex((x) => x.name === 'Weak but minor'));
    expect(p.find((x) => x.name === 'Unknown')!.reasons).toEqual(['No evidence yet']);
    expect(p.find((x) => x.name === 'Blocked')!.reasons).toEqual(['Weak prerequisite: Limits', '2 open mistakes']);
    expect(p.find((x) => x.name === 'Weak')!.reasons[0]).toMatch(/^Estimate \d+%$/);
  });

  it('places concepts by importance and estimate band', () => {
    expect(estimateBand({ pKnown: null, evidenceCount: 0 })).toBe('unknown');
    expect(estimateBand({ pKnown: 0.5, evidenceCount: 3 })).toBe('weak');
    expect(estimateBand({ pKnown: 0.7, evidenceCount: 3 })).toBe('developing');
    expect(estimateBand({ pKnown: 0.9, evidenceCount: 3 })).toBe('strong');
    const m = priorityMatrix([concept('A', [], { importance: 3 }), concept('B', successes(20)), concept('C', failures(5))]);
    expect(m.map((r) => r.importance)).toEqual([3, 2]);
    expect(m[0]!.cells.unknown).toEqual(['A']);
    expect(m[1]!.cells.strong).toEqual(['B']);
    expect(m[1]!.cells.weak).toEqual(['C']);
  });

  it('tracks objectives through introduced, practiced, assessed and mastered', () => {
    expect(objectiveStages(concept('A', []))).toEqual({ introduced: false, practiced: false, assessed: false, mastered: false });
    expect(objectiveStages(concept('A', [ev({ sourceKind: 'exam_answer' })]))).toEqual({ introduced: true, practiced: true, assessed: true, mastered: false });
    const exposed = concept('A', []);
    expect(objectiveStages({ ...exposed, estimate: estimateConcept([], 2, T0) }).introduced).toBe(true);
  });

  it('offers a final revision checklist only in the last three days', () => {
    expect(finalRevision(5, [], 0)).toEqual([]);
    expect(finalRevision(-1, [], 0)).toEqual([]);
    const steps = finalRevision(1, [{ conceptId: 'a', name: 'Laplace', importance: 2, score: 1, reasons: [] }], 2);
    expect(steps.join(' ')).toMatch(/Laplace/);
    expect(steps.join(' ')).toMatch(/2 open entries/);
    expect(steps.join(' ')).toMatch(/sleep/);
  });
});

describe('exam plans and scope', () => {
  it('validates and stores the plan, requirements and sources', async () => {
    const db = await createTestDb();
    const course = await coursesRepo.create(db, { name: 'Signals', code: 'EE201', professor: '', color: '#10B981', icon: 'zap', semesterId: null });
    const examId = await examsRepo.create(db, { courseId: course.id, title: 'Midterm', startsAt: T0 + 10 * DAY });
    expect(await examPlansRepo.get(db, examId)).toMatchObject({ target: '', requirements: [], sources: [], updatedAt: null });
    expect(validatePlan({ target: '', hoursPerWeek: 200, requirements: [], sources: [] })).toMatch(/Hours/);
    expect(parseRequirementLines('- Chapters 1–4\n\n2. No calculator\n', 'professor')).toEqual([
      { text: 'Chapters 1–4', source: 'professor' },
      { text: 'No calculator', source: 'professor' },
    ]);
    await examPlansRepo.save(db, examId, { target: 'Understand transforms', hoursPerWeek: 5, requirements: [{ text: 'Closed book', source: 'syllabus' }], sources: ['d1', 'd1'] }, T0);
    const plan = await examPlansRepo.get(db, examId);
    expect(plan).toMatchObject({ target: 'Understand transforms', hoursPerWeek: 5, sources: ['d1'], updatedAt: T0 });
    expect(await examPlansRepo.addRequirements(db, examId, [{ text: 'closed book', source: 'syllabus' }, { text: 'One formula sheet', source: 'syllabus' }], T0)).toBe(1);
    expect((await examPlansRepo.get(db, examId)).requirements.map((r) => r.text)).toEqual(['Closed book', 'One formula sheet']);
    await examsRepo.remove(db, examId);
    expect((await examPlansRepo.get(db, examId)).updatedAt).toBeNull();
  });

  it('builds the scope from chosen topics with importance, including topics without a concept', async () => {
    const db = await createTestDb();
    const course = await coursesRepo.create(db, { name: 'Signals', code: '', professor: '', color: '#10B981', icon: 'zap', semesterId: null });
    const t1 = await coursesRepo.addTopic(db, course.id, 'Fourier series');
    const t2 = await coursesRepo.addTopic(db, course.id, 'Laplace transform');
    const t3 = await coursesRepo.addTopic(db, course.id, 'Sampling');
    const c1 = await knowledgeRepo.createConcept(db, { name: 'Fourier series', description: '', domain: '', courseId: course.id, topicId: t1.id });
    await knowledgeRepo.createConcept(db, { name: 'Laplace transform', description: '', domain: '', courseId: course.id, topicId: t2.id });
    await knowledgeRepo.createConcept(db, { name: 'Convolution', description: '', domain: '', courseId: course.id, topicId: null });
    await knowledgeRepo.addEvidence(db, { conceptId: c1, sourceKind: 'manual', occurredAt: T0, outcome: 1, independent: true, hintsUsed: 0, kind: 'procedure', difficulty: null, confidence: null, delayDays: null });
    const examId = await examsRepo.create(db, { courseId: course.id, title: 'Final', startsAt: T0 + 5 * DAY });
    const knowledge = assembleKnowledge({
      concepts: await knowledgeRepo.listConcepts(db),
      edges: [],
      evidence: await knowledgeRepo.listEvidence(db),
      mistakes: [],
      exposure: new Map(),
      courses: [],
      pendingTopics: [],
      now: T0,
    });
    const topics = await coursesRepo.listTopics(db, course.id);

    // No explicit scope: every concept of the course plus untracked topics.
    const whole = buildScope({ courseId: course.id, topics, scope: [], knowledge, now: T0 });
    expect(whole.map((i) => i.name).sort()).toEqual(['Convolution', 'Fourier series', 'Laplace transform', 'Sampling']);
    expect(whole.find((i) => i.name === 'Sampling')).toMatchObject({ untracked: true, id: `topic:${t3.id}` });

    await examPlansRepo.setScope(db, examId, [
      { topicId: t1.id, importance: 3 },
      { topicId: t3.id, importance: 1 },
    ]);
    const scope = await examPlansRepo.listScope(db, examId);
    const chosen = buildScope({ courseId: course.id, topics, scope, knowledge, now: T0 });
    expect(chosen.map((i) => [i.name, i.importance, i.untracked])).toEqual([
      ['Fourier series', 3 as Importance, false],
      ['Sampling', 1 as Importance, true],
    ]);
    const r = computeReadiness(chosen, T0);
    expect(r.assessed).toBe(1);
    expect(r.coverage).toBeCloseTo(0.75, 9);
  });
});
