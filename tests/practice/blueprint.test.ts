/**
 * @jest-environment node
 */
import { blueprintsRepo } from '@/database/repositories/blueprints';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { evidenceKindFor } from '@/database/repositories/learningEvidence';
import { practiceRepo } from '@/database/repositories/practice';
import { ASSESSMENT_EVIDENCE, ASSESSMENT_FORMATS, ASSESSMENT_TYPES, parseAssessment } from '@/features/practice/assessment';
import {
  assessmentMix,
  BLUEPRINT_TEMPLATES,
  blueprintCoverage,
  blueprintInstructions,
  blueprintPoints,
  blueprintQuestionCount,
  cleanSpec,
  fitToBlueprint,
  parseSpec,
  validateBlueprint,
  type BlueprintSpec,
} from '@/features/practice/blueprint';
import type { AnswerKey, QuestionInput } from '@/features/practice/model';
import { normalizeGenerated, type GeneratedQuestion } from '@/features/practice/normalize';

import { createTestDb } from '../helpers/nodeDb';

const spec = (over: Partial<BlueprintSpec> = {}): BlueprintSpec => ({
  version: 1,
  timeLimitMinutes: null,
  sections: [
    { assessment: 'explain', format: 'short_answer', count: 2, points: 3, difficulty: 'medium', topics: [] },
    { assessment: 'strategy', format: 'multiple_choice', count: 1, points: 1, difficulty: 'mixed', topics: ['Integration'] },
  ],
  ...over,
});

describe('assessment types', () => {
  it('maps every type to evidence and at least one answer format', () => {
    for (const t of ASSESSMENT_TYPES) {
      expect(ASSESSMENT_EVIDENCE[t]).toBeTruthy();
      expect(ASSESSMENT_FORMATS[t].length).toBeGreaterThan(0);
    }
    expect(ASSESSMENT_EVIDENCE.strategy).toBe('strategy');
    expect(ASSESSMENT_EVIDENCE.unfamiliar).toBe('transfer');
    expect(ASSESSMENT_EVIDENCE.explain).toBe('explanation');
  });

  it('reads stored values safely', () => {
    expect(parseAssessment('spot_error')).toBe('spot_error');
    expect(parseAssessment('nonsense')).toBeNull();
    expect(parseAssessment(null)).toBeNull();
  });

  it('chooses the evidence kind from the assessment type, falling back to the answer format', () => {
    expect(evidenceKindFor('multiple_choice', 'strategy')).toBe('strategy');
    expect(evidenceKindFor('handwritten', 'unfamiliar')).toBe('transfer');
    expect(evidenceKindFor('multiple_choice', null)).toBe('recall');
    expect(evidenceKindFor('math', 'bogus')).toBe('procedure');
  });
});

describe('blueprint validation', () => {
  it('accepts a sound blueprint and every built-in template', () => {
    expect(validateBlueprint({ name: 'Midterm', description: '', spec: spec() })).toBeNull();
    for (const t of BLUEPRINT_TEMPLATES) expect(validateBlueprint(t)).toBeNull();
  });

  it('rejects empty names, empty or oversized blueprints and bad sections', () => {
    expect(validateBlueprint({ name: ' ', description: '', spec: spec() })).toMatch(/name/);
    expect(validateBlueprint({ name: 'X', description: '', spec: spec({ sections: [] }) })).toMatch(/at least one section/);
    const big = spec({ sections: Array.from({ length: 3 }, () => ({ assessment: 'recall' as const, format: 'short_answer' as const, count: 20, points: 1, difficulty: 'easy' as const, topics: [] })) });
    expect(validateBlueprint({ name: 'X', description: '', spec: big })).toMatch(/At most 40 questions/);
    const zero = spec({ sections: [{ assessment: 'explain', format: 'short_answer', count: 0, points: 1, difficulty: 'easy', topics: [] }] });
    expect(validateBlueprint({ name: 'X', description: '', spec: zero })).toMatch(/Section 1: 1 to 20/);
    const tf = spec({ sections: [{ assessment: 'explain', format: 'true_false', count: 1, points: 1, difficulty: 'easy', topics: [] }] });
    expect(validateBlueprint({ name: 'X', description: '', spec: tf })).toMatch(/true or false cannot show explain/);
    const proof = spec({ sections: [{ assessment: 'proof', format: 'multiple_choice', count: 1, points: 1, difficulty: 'easy', topics: [] }] });
    expect(validateBlueprint({ name: 'X', description: '', spec: proof })).toMatch(/proof/);
    expect(validateBlueprint({ name: 'X', description: '', spec: spec({ timeLimitMinutes: 0 }) })).toMatch(/time limit/);
  });

  it('counts questions and points, and cleans topics and points', () => {
    expect(blueprintQuestionCount(spec())).toBe(3);
    expect(blueprintPoints(spec())).toBe(7);
    const cleaned = cleanSpec(spec({ sections: [{ assessment: 'explain', format: 'short_answer', count: 1, points: 2.3, difficulty: 'easy', topics: [' A ', '', 'A'] }] }));
    expect(cleaned.sections[0]).toMatchObject({ points: 2.5, topics: ['A'] });
  });

  it('parses stored JSON, dropping broken sections instead of throwing', () => {
    expect(parseSpec(JSON.stringify(spec()))).toEqual(spec());
    const mixed = JSON.stringify({ sections: [{ assessment: 'nope', format: 'math', count: 1, points: 1 }, spec().sections[0]], timeLimitMinutes: 9999 });
    expect(parseSpec(mixed)).toEqual({ version: 1, sections: [spec().sections[0]], timeLimitMinutes: null });
    expect(parseSpec('not json')).toBeNull();
    expect(parseSpec(JSON.stringify({ sections: [] }))).toBeNull();
  });

  it('writes one instruction line per section naming the assessment value', () => {
    const lines = blueprintInstructions(spec());
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"assessment" = "strategy"');
    expect(lines[1]).toContain('on Integration');
  });
});

const q = (id: string, assessment: QuestionInput['assessment'], type: 'short_answer' | 'multiple_choice' = 'short_answer') => ({
  id,
  assessment,
  key: (type === 'short_answer' ? { type, accepted: ['x'], tolerance: null } : { type, options: ['a', 'b'], correct: [0] }) as AnswerKey,
  points: 1,
});

describe('blueprint coverage and fitting', () => {
  it('matches each question to at most one section', () => {
    const cov = blueprintCoverage(spec(), [q('1', 'explain'), q('2', 'explain'), q('3', 'explain'), q('4', 'recall')]);
    expect(cov.rows.map((r) => [r.have, r.wanted])).toEqual([
      [2, 2],
      [0, 1],
    ]);
    expect(cov.complete).toBe(false);
    expect(cov.extra).toBe(2);
    const done = blueprintCoverage(spec(), [q('1', 'explain'), q('2', 'explain'), q('3', 'strategy', 'multiple_choice')]);
    expect(done.complete).toBe(true);
  });

  it('orders generated questions by section, applies section points and drops the rest', () => {
    const fitted = fitToBlueprint(spec(), [q('a', 'strategy', 'multiple_choice'), q('b', 'explain'), q('c', 'recall'), q('d', 'explain'), q('e', 'explain')]);
    expect(fitted.questions.map((x) => x.id)).toEqual(['b', 'd', 'a']);
    expect(fitted.questions.map((x) => x.points)).toEqual([3, 3, 1]);
    expect(fitted.dropped).toBe(2);
  });

  it('counts the assessment mix, with older questions as not set', () => {
    expect(assessmentMix([{ assessment: 'explain' }, { assessment: 'explain' }, {}])).toEqual([
      { assessment: 'explain', count: 2 },
      { assessment: null, count: 1 },
    ]);
  });

  it('keeps generated assessment types only when the blueprint asked for them', () => {
    const g = (assessment: string): GeneratedQuestion => ({
      type: 'short_answer',
      prompt: `Why ${assessment}?`,
      options: null,
      answer: 'Because',
      acceptedAnswers: null,
      tolerance: null,
      language: null,
      explanation: '',
      points: 2,
      topic: null,
      source: null,
      assessment,
    });
    const r = normalizeGenerated({ title: 'T', questions: [g('explain'), g('proof'), g('junk')] }, { allowedTypes: ['short_answer'], markers: new Set(), limit: 10, allowedAssessments: ['explain'] });
    expect(r.questions.map((x) => x.assessment)).toEqual(['explain', null, null]);
    const plain = normalizeGenerated({ title: 'T', questions: [g('explain')] }, { allowedTypes: ['short_answer'], markers: new Set(), limit: 10 });
    expect('assessment' in plain.questions[0]!).toBe(false);
  });
});

describe('blueprint and assessment storage', () => {
  it('creates, lists, updates and deletes blueprints; exams keep their snapshot', async () => {
    const db = await createTestDb();
    const id = await blueprintsRepo.create(db, { name: ' Midterm ', description: '', courseId: null, spec: spec() }, 1000);
    expect((await blueprintsRepo.list(db)).map((b) => b.name)).toEqual(['Midterm']);
    await expect(blueprintsRepo.create(db, { name: '', description: '', courseId: null, spec: spec() })).rejects.toThrow(/name/);
    await blueprintsRepo.update(db, id, { name: 'Final', description: 'd', courseId: null, spec: spec({ timeLimitMinutes: 90 }) }, 2000);
    expect((await blueprintsRepo.get(db, id))?.spec.timeLimitMinutes).toBe(90);

    const examId = await practiceRepo.create(
      db,
      { title: 'From blueprint', description: '', courseId: null, timeLimitMinutes: null, difficulty: null },
      { blueprint: (await blueprintsRepo.get(db, id))!.spec, questions: [{ prompt: 'Why?', explanation: '', points: 3, topic: null, key: { type: 'short_answer', accepted: ['x'], tolerance: null }, assessment: 'explain' }] },
    );
    await blueprintsRepo.remove(db, id);
    expect(await blueprintsRepo.list(db)).toEqual([]);
    const exam = await practiceRepo.get(db, examId);
    expect(exam?.blueprint?.timeLimitMinutes).toBe(90);
    const [question] = await practiceRepo.listQuestions(db, examId);
    expect(question!.assessment).toBe('explain');

    // Updating without an assessment keeps it; null clears it.
    await practiceRepo.updateQuestion(db, question!.id, { prompt: 'Why really?', explanation: '', points: 3, topic: null, key: { type: 'short_answer', accepted: ['x'], tolerance: null } });
    expect((await practiceRepo.getQuestion(db, question!.id))!.assessment).toBe('explain');
    await practiceRepo.updateQuestion(db, question!.id, { prompt: 'Why really?', explanation: '', points: 3, topic: null, key: { type: 'short_answer', accepted: ['x'], tolerance: null }, assessment: null });
    expect((await practiceRepo.getQuestion(db, question!.id))!.assessment).toBeNull();
  });

  it('records a graded "choose a method" answer as strategy evidence and a calculation as procedure', async () => {
    const db = await createTestDb();
    await knowledgeRepo.createConcept(db, { name: 'Integration', description: '', domain: '', courseId: null, topicId: null });
    const examId = await practiceRepo.create(
      db,
      { title: 'Quiz', description: '', courseId: null, timeLimitMinutes: null, difficulty: null },
      {
        questions: [
          { prompt: 'Which method?', explanation: '', points: 1, topic: 'Integration', key: { type: 'multiple_choice', options: ['Parts', 'Substitution'], correct: [1] }, assessment: 'strategy' },
          { prompt: '2+2', explanation: '', points: 1, topic: 'Integration', key: { type: 'math', value: '4', tolerance: null }, assessment: 'calculate' },
        ],
      },
    );
    const qs = await practiceRepo.listQuestions(db, examId);
    const attemptId = await practiceRepo.startAttempt(db, examId, { mode: 'simulation', timeLimitMinutes: null }, 5000);
    await practiceRepo.saveAnswer(db, attemptId, qs[0]!.id, JSON.stringify([1]), 5100);
    await practiceRepo.saveAnswer(db, attemptId, qs[1]!.id, '5', 5100);
    await practiceRepo.submitAttempt(db, attemptId, 6000);
    const evidence = await knowledgeRepo.listEvidence(db);
    expect(evidence.map((e) => [e.kind, e.outcome]).sort()).toEqual([
      ['procedure', 0],
      ['strategy', 1],
    ]);
  });
});
