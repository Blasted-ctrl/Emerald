/**
 * @jest-environment node
 */
import { coursesRepo } from '@/database/repositories/courses';
import { flashcardsRepo } from '@/database/repositories/flashcards';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { practiceRepo } from '@/database/repositories/practice';
import { searchAll } from '@/database/repositories/search';
import { reviewCard, type Grade } from '@/features/flashcards/srs';
import { draftFromAnswer } from '@/features/knowledge/drafts';
import { buildLearningExport } from '@/features/knowledge/exportData';
import { cacheIsStale, cacheRows, loadKnowledge } from '@/features/knowledge/queries';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';
import { DAY, T0 } from './helpers';

const EXPLAIN = 'The derivative is defined as the limit of a difference quotient.';

async function course(db: NodeSqlDatabase, name = 'Calculus') {
  const c = await coursesRepo.create(db, { name, code: '', professor: '', color: '#10B981', icon: 'sigma', semesterId: null }, T0);
  return c;
}

async function rate(db: NodeSqlDatabase, cardId: string, grade: Grade, now: number) {
  const card = (await flashcardsRepo.getCard(db, cardId))!;
  const outcome = await reviewCard(card.id, card, grade, now);
  return flashcardsRepo.recordReview(db, card, grade, outcome, { now });
}

describe('concepts', () => {
  it('creates concepts 1:1 from course topics, once', async () => {
    const db = await createTestDb();
    const c = await course(db);
    await coursesRepo.addTopic(db, c.id, 'Limits', T0);
    await coursesRepo.addTopic(db, c.id, 'Derivatives', T0);
    expect(await knowledgeRepo.topicsWithoutConcepts(db)).toEqual([{ courseId: c.id, courseName: 'Calculus', courseColor: '#10B981', count: 2 }]);
    expect(await knowledgeRepo.createFromTopics(db, c.id, T0)).toBe(2);
    expect(await knowledgeRepo.createFromTopics(db, c.id, T0)).toBe(0);
    const list = await knowledgeRepo.listConcepts(db);
    expect(list.map((x) => [x.name, x.courseName, x.topicName])).toEqual([
      ['Derivatives', 'Calculus', 'Derivatives'],
      ['Limits', 'Calculus', 'Limits'],
    ]);
    expect(await knowledgeRepo.topicsWithoutConcepts(db)).toEqual([]);
  });

  it('validates and keeps one concept per topic', async () => {
    const db = await createTestDb();
    const c = await course(db);
    const t = await coursesRepo.addTopic(db, c.id, 'Limits', T0);
    await expect(knowledgeRepo.createConcept(db, { name: ' ', description: '', domain: '', courseId: null, topicId: null })).rejects.toThrow(/name/);
    await knowledgeRepo.createConcept(db, { name: 'Limits', description: '', domain: 'Analysis', courseId: c.id, topicId: t.id });
    await expect(knowledgeRepo.createConcept(db, { name: 'Other', description: '', domain: '', courseId: c.id, topicId: t.id })).rejects.toThrow(/already has a concept/);
  });

  it('survives deleting its course (set to unfiled)', async () => {
    const db = await createTestDb();
    const c = await course(db);
    const id = await knowledgeRepo.createConcept(db, { name: 'Limits', description: '', domain: '', courseId: c.id, topicId: null });
    await coursesRepo.remove(db, c.id);
    expect((await knowledgeRepo.getConcept(db, id))!.courseId).toBeNull();
  });
});

describe('connections', () => {
  it('requires an explanation, rejects duplicates and prerequisite loops', async () => {
    const db = await createTestDb();
    const a = await knowledgeRepo.createConcept(db, { name: 'Limits', description: '', domain: '', courseId: null, topicId: null });
    const b = await knowledgeRepo.createConcept(db, { name: 'Derivatives', description: '', domain: '', courseId: null, topicId: null });
    await expect(knowledgeRepo.addEdge(db, { fromId: a, toId: b, type: 'prerequisite_of', explanation: 'related', confidence: 0.8 })).rejects.toThrow(/not only/);
    const id = await knowledgeRepo.addEdge(db, { fromId: a, toId: b, type: 'prerequisite_of', explanation: EXPLAIN, confidence: 0.8, references: ['Stewart 2.7', ' '] });
    await expect(knowledgeRepo.addEdge(db, { fromId: a, toId: b, type: 'prerequisite_of', explanation: EXPLAIN, confidence: 0.8 })).rejects.toThrow(/already exists/);
    await expect(knowledgeRepo.addEdge(db, { fromId: b, toId: a, type: 'prerequisite_of', explanation: EXPLAIN, confidence: 0.8 })).rejects.toThrow(/loop/);
    const [edge] = await knowledgeRepo.listEdges(db, { conceptId: b });
    expect(edge).toMatchObject({ id, status: 'accepted', origin: 'user', references: ['Stewart 2.7'], confidence: 0.8 });
  });

  it('stores symmetric edges once and supports suggested → accepted/rejected', async () => {
    const db = await createTestDb();
    const a = await knowledgeRepo.createConcept(db, { name: 'Mean', description: '', domain: '', courseId: null, topicId: null });
    const b = await knowledgeRepo.createConcept(db, { name: 'Median', description: '', domain: '', courseId: null, topicId: null });
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const id = await knowledgeRepo.addEdge(db, {
      fromId: hi,
      toId: lo,
      type: 'commonly_confused_with',
      explanation: 'Both summarise the centre of data but react differently to outliers.',
      confidence: 0.6,
      origin: 'ai',
    });
    await expect(
      knowledgeRepo.addEdge(db, { fromId: lo, toId: hi, type: 'commonly_confused_with', explanation: 'Both summarise the centre of a data set in different ways.', confidence: 0.6 }),
    ).rejects.toThrow(/already exists/);
    let [edge] = await knowledgeRepo.listEdges(db);
    expect(edge).toMatchObject({ fromId: lo, toId: hi, status: 'suggested', origin: 'ai' });
    await knowledgeRepo.setEdgeStatus(db, id, 'rejected');
    [edge] = await knowledgeRepo.listEdges(db);
    expect(edge!.status).toBe('rejected');
    await knowledgeRepo.updateEdge(db, id, { explanation: 'Both describe a typical value; the median ignores extreme values.', evidence: 'Lecture 3', confidence: 0.9, references: [] });
    [edge] = await knowledgeRepo.listEdges(db);
    expect(edge).toMatchObject({ evidence: 'Lecture 3', confidence: 0.9 });
  });
});

describe('evidence capture hooks', () => {
  it('flashcard reviews write recall evidence for concepts matching the card topic, and undo removes it', async () => {
    const db = await createTestDb();
    const c = await course(db);
    const concept = await knowledgeRepo.createConcept(db, { name: 'Limits', description: '', domain: '', courseId: c.id, topicId: null });
    const deck = await flashcardsRepo.createDeck(db, { name: 'Calc', courseId: c.id }, T0);
    const [card, other] = await flashcardsRepo.createCards(db, deck, [{ front: 'lim', back: 'x', topic: ' limits ' }, { front: 'q', back: 'a', topic: 'Series' }], T0);
    // First presentation of a new card is exposure, not retrieval.
    await rate(db, card!, 3, T0 + DAY);
    expect(await knowledgeRepo.listEvidence(db)).toEqual([]);
    const reviewId = await rate(db, card!, 1, T0 + 3 * DAY);
    await rate(db, other!, 3, T0 + DAY);
    const evidence = await knowledgeRepo.listEvidence(db);
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({ conceptId: concept, sourceKind: 'flashcard_review', sourceId: reviewId, kind: 'recall', outcome: 0, independent: true });
    expect(evidence[0]!.delayDays).toBeCloseTo(2, 5);
    await flashcardsRepo.undoReview(db, reviewId);
    expect(await knowledgeRepo.listEvidence(db)).toEqual([]);
    // Cards count as exposure for the concept.
    expect((await knowledgeRepo.exposureCounts(db)).get(concept)).toBe(1);
  });

  it('graded exam answers write evidence on submit and are replaced on regrade', async () => {
    const db = await createTestDb();
    const c = await course(db);
    const topic = await coursesRepo.addTopic(db, c.id, 'Derivatives', T0);
    await knowledgeRepo.createFromTopics(db, c.id, T0);
    const [concept] = await knowledgeRepo.listConcepts(db);
    const examId = await practiceRepo.create(
      db,
      { title: 'Quiz', description: '', courseId: c.id, timeLimitMinutes: null, difficulty: 'hard' },
      {
        questions: [
          { prompt: 'd/dx x^2', explanation: '', points: 2, topic: 'derivatives', key: { type: 'short_answer', accepted: ['2x'], tolerance: null } },
          { prompt: 'Pick', explanation: '', points: 1, topic: null, key: { type: 'multiple_choice', options: ['a', 'b'], correct: [0] } },
          { prompt: 'Implement', explanation: '', points: 4, topic: 'Derivatives', key: { type: 'code', reference: 'def d(f): ...', language: 'python' } },
        ],
      },
      T0,
    );
    const questions = await practiceRepo.listQuestions(db, examId);
    expect(topic.id).toBeTruthy();
    const attemptId = await practiceRepo.startAttempt(db, examId, { mode: 'simulation', timeLimitMinutes: null }, T0);
    await practiceRepo.saveAnswer(db, attemptId, questions[0]!.id, '2x', T0 + 1000);
    await practiceRepo.saveAnswer(db, attemptId, questions[2]!.id, 'def d(f): return f', T0 + 1000);
    await practiceRepo.submitAttempt(db, attemptId, T0 + 2000);
    let evidence = await knowledgeRepo.listEvidence(db);
    // The code answer awaits grading, so only the short answer counts so far.
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({ conceptId: concept!.id, sourceKind: 'exam_answer', kind: 'explanation', outcome: 1, difficulty: 0.8, occurredAt: T0 + 2000 });
    await practiceRepo.applyGrades(db, attemptId, [{ questionId: questions[2]!.id, points: 1, isCorrect: false, feedback: 'Gap in step 2', grader: 'manual' }], T0 + 3000);
    evidence = await knowledgeRepo.listEvidence(db);
    expect(evidence.map((e) => [e.kind, e.outcome]).sort()).toEqual([
      ['explanation', 1],
      ['procedure', 0.25],
    ]);
    await practiceRepo.overrideAnswer(db, attemptId, questions[0]!.id, { points: 1, isCorrect: false }, T0 + 4000);
    evidence = await knowledgeRepo.listEvidence(db);
    expect(evidence).toHaveLength(2);
    expect(evidence.find((e) => e.kind === 'explanation')!.outcome).toBe(0.5);
  });

  it('backfills from earlier history without duplicating', async () => {
    const db = await createTestDb();
    const c = await course(db);
    const deck = await flashcardsRepo.createDeck(db, { name: 'Calc', courseId: c.id }, T0);
    const [card] = await flashcardsRepo.createCards(db, deck, [{ front: 'lim', back: 'x', topic: 'Limits' }], T0);
    await rate(db, card!, 3, T0 + DAY);
    await rate(db, card!, 3, T0 + 5 * DAY);
    await rate(db, card!, 1, T0 + 20 * DAY);
    const examId = await practiceRepo.create(
      db,
      { title: 'Quiz', description: '', courseId: c.id, timeLimitMinutes: null, difficulty: null },
      { questions: [{ prompt: 'Pick', explanation: '', points: 1, topic: 'Limits', key: { type: 'multiple_choice', options: ['a', 'b'], correct: [0] } }] },
      T0,
    );
    const [q] = await practiceRepo.listQuestions(db, examId);
    const attemptId = await practiceRepo.startAttempt(db, examId, { mode: 'practice', timeLimitMinutes: null }, T0);
    await practiceRepo.saveAnswer(db, attemptId, q!.id, '[0]', T0);
    await practiceRepo.submitAttempt(db, attemptId, T0 + 1000);
    // The concept is created afterwards: nothing was captured live.
    const concept = await knowledgeRepo.createConcept(db, { name: 'Limits', description: '', domain: '', courseId: c.id, topicId: null });
    expect(await knowledgeRepo.listEvidence(db)).toEqual([]);
    expect(await knowledgeRepo.backfillEvidence(db)).toEqual({ reviews: 2, answers: 1 });
    expect(await knowledgeRepo.backfillEvidence(db)).toEqual({ reviews: 0, answers: 1 });
    const evidence = await knowledgeRepo.listEvidence(db, { conceptId: concept });
    expect(evidence.map((e) => [e.sourceKind, e.outcome])).toEqual([
      ['exam_answer', 1],
      ['flashcard_review', 1],
      ['flashcard_review', 0],
    ]);
    expect(evidence[2]!.delayDays).toBeCloseTo(15, 5);
  });
});

describe('evidence management and estimates', () => {
  it('adds, validates, deletes per concept and all, and keeps the cache in step', async () => {
    const db = await createTestDb();
    const a = await knowledgeRepo.createConcept(db, { name: 'Limits', description: '', domain: '', courseId: null, topicId: null });
    const b = await knowledgeRepo.createConcept(db, { name: 'Series', description: '', domain: '', courseId: null, topicId: null });
    const base = { sourceKind: 'self_check' as const, occurredAt: T0, outcome: 1, independent: true, hintsUsed: 0, kind: 'procedure' as const, difficulty: null, confidence: 4, delayDays: null };
    await expect(knowledgeRepo.addEvidence(db, { ...base, conceptId: a, outcome: 2 })).rejects.toThrow(/outcome/);
    await expect(knowledgeRepo.addEvidence(db, { ...base, conceptId: a, confidence: 9 })).rejects.toThrow(/Confidence/);
    await knowledgeRepo.addEvidence(db, { ...base, conceptId: a });
    await knowledgeRepo.addEvidence(db, { ...base, conceptId: b, kind: 'recall' });

    const data = await loadKnowledge(db, T0 + DAY);
    expect(data.byId.get(a)!.estimate.level).toBe('applied');
    expect(data.byId.get(b)!.estimate.level).toBe('recognized');
    const cache = await knowledgeRepo.readMasteryCache(db);
    expect(cache).toHaveLength(2);
    expect(cacheIsStale(cache, cacheRows(data.concepts, T0 + 2 * DAY))).toBe(false);

    expect(await knowledgeRepo.clearEvidence(db, a)).toBe(1);
    const after = await loadKnowledge(db, T0 + DAY);
    expect(after.byId.get(a)!.estimate).toMatchObject({ level: 'unexplored', pKnown: null });
    expect(await knowledgeRepo.clearEvidence(db, null)).toBe(1);
    expect(await knowledgeRepo.evidenceCount(db)).toBe(0);
  });

  it('search finds concepts with their level', async () => {
    const db = await createTestDb();
    const c = await course(db);
    const id = await knowledgeRepo.createConcept(db, { name: 'Laplace transform', description: '', domain: '', courseId: c.id, topicId: null });
    await loadKnowledge(db, T0);
    const results = await searchAll(db, 'laplace');
    expect(results.find((r) => r.kind === 'concept')).toMatchObject({ id, title: 'Laplace transform', subtitle: 'Unexplored · Calculus' });
  });

  it('exports records and estimates in separate sections', async () => {
    const db = await createTestDb();
    const a = await knowledgeRepo.createConcept(db, { name: 'Limits', description: '', domain: '', courseId: null, topicId: null });
    await knowledgeRepo.addEvidence(db, { conceptId: a, sourceKind: 'manual', occurredAt: T0, outcome: 1, independent: true, hintsUsed: 0, kind: 'recall', difficulty: null, confidence: null, delayDays: null });
    const data = await loadKnowledge(db, T0);
    const out = buildLearningExport(await knowledgeRepo.exportRecords(db), data.concepts, T0);
    expect(out.records.evidence).toHaveLength(1);
    expect(out.records.evidence[0]).not.toHaveProperty('level');
    expect(out.estimates[0]).toMatchObject({ conceptId: a, level: 'recognized' });
    expect(out.model.priors).toEqual({ pL0: 0.2, pT: 0.1, pG: 0.2, pS: 0.1 });
    expect(JSON.parse(JSON.stringify(out)).format).toBe('emerald-learning-data');
  });
});

describe('mistake journal', () => {
  it('creates from an exam answer, links concepts, and resolves only via a later independent success', async () => {
    const db = await createTestDb();
    const concept = await knowledgeRepo.createConcept(db, { name: 'Chain rule', description: '', domain: '', courseId: null, topicId: null });
    const draft = draftFromAnswer({
      examTitle: 'Quiz 2',
      courseId: null,
      question: {
        id: 'q',
        examId: 'e',
        position: 0,
        prompt: 'Differentiate sin(x^2)',
        explanation: 'Use the chain rule.',
        points: 1,
        topic: 'Chain rule',
        key: { type: 'short_answer', accepted: ['2x cos(x^2)'], tolerance: null },
      },
      answer: { id: 'ans1', attemptId: 't', questionId: 'q', response: 'cos(x^2)', isCorrect: false, points: 0, grader: 'auto', feedback: '', updatedAt: T0 },
      questionIndex: 0,
      submittedAt: T0,
      conceptIds: [concept],
    });
    expect(draft).toMatchObject({ attempt: 'cos(x^2)', sources: ['Quiz 2, question 1'], sourceKind: 'exam_answer', sourceId: 'ans1', nextReviewAt: T0 + 7 * DAY });
    expect(draft.correctReasoning).toMatch(/Use the chain rule/);
    const id = await knowledgeRepo.createMistake(db, { ...draft, errorType: 'identity' }, T0);
    expect(await knowledgeRepo.mistakeForSource(db, 'exam_answer', 'ans1')).toBe(id);

    let m = (await knowledgeRepo.getMistake(db, id))!;
    expect(m).toMatchObject({ status: 'suspected', conceptIds: [concept], errorType: 'identity' });
    await knowledgeRepo.setMistakeStatus(db, id, 'verified', T0);
    await expect(knowledgeRepo.setMistakeStatus(db, id, 'resolved', T0 + DAY)).rejects.toThrow(/independent, hint-free success/);

    // A reassessment with hints, before the date, does not resolve it.
    let r = await knowledgeRepo.recordReassessment(db, id, { outcome: 1, independent: true, hintsUsed: 1, confidence: 3, kind: 'procedure', at: T0 + 8 * DAY }, T0 + 8 * DAY);
    expect(r.canResolve).toBe(false);
    r = await knowledgeRepo.recordReassessment(db, id, { outcome: 1, independent: true, hintsUsed: 0, confidence: 4, kind: 'procedure', at: T0 + 9 * DAY }, T0 + 9 * DAY);
    expect(r.canResolve).toBe(true);
    await knowledgeRepo.setMistakeStatus(db, id, 'resolved', T0 + 9 * DAY);
    m = (await knowledgeRepo.getMistake(db, id))!;
    expect(m.status).toBe('resolved');
    expect(m.reassessments).toHaveLength(2);
    expect(m.resolutionEvidenceId).toBeTruthy();
    const evidence = await knowledgeRepo.listEvidence(db, { conceptId: concept });
    expect(evidence.map((e) => e.sourceKind)).toEqual(['self_check', 'self_check']);
    expect(evidence[1]!.delayDays).toBeCloseTo(9, 5);
    await expect(knowledgeRepo.setMistakeStatus(db, id, 'rejected')).rejects.toThrow(/cannot become/);
  });

  it('edits concept links and keeps entries when a concept is deleted', async () => {
    const db = await createTestDb();
    const a = await knowledgeRepo.createConcept(db, { name: 'A', description: '', domain: '', courseId: null, topicId: null });
    const b = await knowledgeRepo.createConcept(db, { name: 'B', description: '', domain: '', courseId: null, topicId: null });
    const input = {
      problem: 'Solve 2x + 3 = 7',
      attempt: 'x = 5',
      incorrectStep: 'Added 3 instead of subtracting',
      correctReasoning: 'x = 2',
      suspectedCause: 'Rushed',
      errorType: 'arithmetic' as const,
      courseId: null,
      conceptIds: [a],
      sources: [],
      occurredAt: T0,
      nextReviewAt: null,
    };
    await expect(knowledgeRepo.createMistake(db, { ...input, problem: ' ' })).rejects.toThrow(/problem/);
    const id = await knowledgeRepo.createMistake(db, input, T0);
    await knowledgeRepo.updateMistake(db, id, { ...input, conceptIds: [a, b] }, T0);
    expect((await knowledgeRepo.listMistakes(db, { conceptId: b })).map((m) => m.id)).toEqual([id]);
    expect(await knowledgeRepo.conceptImpact(db, a)).toEqual({ evidence: 0, edges: 0, mistakes: 1 });
    await knowledgeRepo.removeConcept(db, a);
    expect((await knowledgeRepo.getMistake(db, id))!.conceptIds).toEqual([b]);
  });
});
