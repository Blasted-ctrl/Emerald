/**
 * @jest-environment node
 */
import { coursesRepo } from '@/database/repositories/courses';
import { practiceRepo, type ExamInput } from '@/database/repositories/practice';
import type { QuestionInput } from '@/features/practice/model';

import { createTestDb } from '../helpers/nodeDb';

const exam = (over: Partial<ExamInput> = {}): ExamInput => ({
  title: 'Midterm practice',
  description: '',
  courseId: null,
  timeLimitMinutes: null,
  difficulty: null,
  ...over,
});

const mcq = (topic: string | null = 'Limits', points = 1): QuestionInput => ({
  prompt: 'Pick B',
  explanation: 'B is right',
  points,
  topic,
  key: { type: 'multiple_choice', options: ['A', 'B', 'C'], correct: [1] },
});
const tf = (topic: string | null = 'Series'): QuestionInput => ({
  prompt: 'Sky is blue',
  explanation: '',
  points: 1,
  topic,
  key: { type: 'true_false', correct: true },
});
const code = (topic: string | null = 'Recursion'): QuestionInput => ({
  prompt: 'Write fib',
  explanation: '',
  points: 4,
  topic,
  key: { type: 'code', reference: 'def fib(n): ...', language: 'python' },
});

describe('practiceRepo exams and questions', () => {
  it('creates, lists, updates and deletes exams with summary counts', async () => {
    const db = await createTestDb();
    const course = await coursesRepo.create(db, { name: 'Calculus', code: 'MATH101', professor: '', color: '#10B981', icon: 'sigma', semesterId: null });
    const id = await practiceRepo.create(db, exam({ title: '  Week 3 ', courseId: course.id, timeLimitMinutes: 30 }), {
      questions: [mcq(), tf()],
    });
    const listed = await practiceRepo.list(db);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id,
      title: 'Week 3',
      courseName: 'Calculus',
      questionCount: 2,
      totalPoints: 2,
      attemptCount: 0,
      bestRatio: null,
      openAttemptId: null,
      source: 'manual',
    });
    expect(await practiceRepo.list(db, { courseId: course.id })).toHaveLength(1);
    expect(await practiceRepo.list(db, { courseId: 'other' })).toHaveLength(0);

    await practiceRepo.update(db, id, exam({ title: 'Renamed', difficulty: 'hard', timeLimitMinutes: 45 }));
    expect(await practiceRepo.get(db, id)).toMatchObject({ title: 'Renamed', difficulty: 'hard', courseId: null, timeLimitMinutes: 45 });

    await expect(practiceRepo.create(db, exam({ title: ' ' }))).rejects.toThrow(/title/);
    await expect(practiceRepo.create(db, exam({ timeLimitMinutes: 0 }))).rejects.toThrow(/time limit/);
    // An invalid question rolls the whole exam back.
    await expect(practiceRepo.create(db, exam(), { questions: [{ ...mcq(), prompt: '' }] })).rejects.toThrow();
    expect(await practiceRepo.list(db)).toHaveLength(1);
  });

  it('stores AI sources', async () => {
    const db = await createTestDb();
    const id = await practiceRepo.create(db, exam(), { source: 'ai', sources: ['Slides: pages 1–3'], questions: [tf()] });
    expect(await practiceRepo.get(db, id)).toMatchObject({ source: 'ai', sources: ['Slides: pages 1–3'] });
  });

  it('adds, edits, reorders and removes questions keeping positions contiguous', async () => {
    const db = await createTestDb();
    const id = await practiceRepo.create(db, exam());
    const a = await practiceRepo.addQuestion(db, id, mcq());
    const b = await practiceRepo.addQuestion(db, id, tf());
    const c = await practiceRepo.addQuestion(db, id, code());
    let qs = await practiceRepo.listQuestions(db, id);
    expect(qs.map((q) => q.id)).toEqual([a, b, c]);
    expect(qs[0]!.key).toEqual({ type: 'multiple_choice', options: ['A', 'B', 'C'], correct: [1] });

    await practiceRepo.moveQuestion(db, c, 0);
    qs = await practiceRepo.listQuestions(db, id);
    expect(qs.map((q) => q.id)).toEqual([c, a, b]);
    expect(qs.map((q) => q.position)).toEqual([0, 1, 2]);

    await practiceRepo.updateQuestion(db, a, { ...mcq(), prompt: 'Now a maths question', key: { type: 'math', value: '3/4', tolerance: 0.01 } });
    expect(await practiceRepo.getQuestion(db, a)).toMatchObject({ prompt: 'Now a maths question', key: { type: 'math', value: '3/4', tolerance: 0.01 } });
    await expect(practiceRepo.updateQuestion(db, a, { ...mcq(), key: { type: 'multiple_choice', options: ['x'], correct: [0] } })).rejects.toThrow();

    await practiceRepo.removeQuestion(db, c);
    qs = await practiceRepo.listQuestions(db, id);
    expect(qs.map((q) => q.id)).toEqual([a, b]);
    expect(qs.map((q) => q.position)).toEqual([0, 1]);
  });
});

describe('practiceRepo attempts', () => {
  it('runs the attempt lifecycle: start, autosave (upsert), submit, AI grades and override', async () => {
    const db = await createTestDb();
    const id = await practiceRepo.create(db, exam({ timeLimitMinutes: 20 }), { questions: [mcq('Limits', 2), tf(), code()] });
    const [q1, q2, q3] = await practiceRepo.listQuestions(db, id);

    await expect(practiceRepo.startAttempt(db, await practiceRepo.create(db, exam()), { mode: 'practice', timeLimitMinutes: null })).rejects.toThrow(/at least one question/);

    const attemptId = await practiceRepo.startAttempt(db, id, { mode: 'simulation', timeLimitMinutes: 20 }, 1_000);
    expect((await practiceRepo.get(db, id))!.openAttemptId).toBe(attemptId);
    expect(await practiceRepo.listOpenAttempts(db)).toMatchObject([{ id: attemptId, examTitle: 'Midterm practice', questionCount: 3, answeredCount: 0 }]);

    await practiceRepo.saveAnswer(db, attemptId, q1!.id, '[0]', 2_000);
    await practiceRepo.saveAnswer(db, attemptId, q1!.id, '[1]', 3_000); // upsert, not a second row
    await practiceRepo.saveAnswer(db, attemptId, q3!.id, 'def fib(n): return n', 3_000);
    await practiceRepo.saveAnswer(db, attemptId, q2!.id, '   ', 3_000); // cleared
    const open = await practiceRepo.getAttempt(db, attemptId);
    expect(Object.keys(open!.answers)).toHaveLength(3);
    expect(open!.answers[q1!.id]).toMatchObject({ response: '[1]', points: null, updatedAt: 3_000 });
    expect(open!.answers[q2!.id]!.response).toBeNull();
    expect((await practiceRepo.listOpenAttempts(db))[0]!.answeredCount).toBe(2);

    // Submitting 30 minutes later: duration is capped at the 20 minute limit.
    const result = await practiceRepo.submitAttempt(db, attemptId, 1_000 + 30 * 60_000);
    expect(result).toEqual({ score: 2, maxScore: 7, pending: 1 });
    await expect(practiceRepo.saveAnswer(db, attemptId, q1!.id, '[0]')).rejects.toThrow(/submitted/);
    await expect(practiceRepo.submitAttempt(db, attemptId)).rejects.toThrow(/submitted/);

    let detail = await practiceRepo.getAttempt(db, attemptId);
    expect(detail!.attempt).toMatchObject({ mode: 'simulation', durationSeconds: 1200, timeLimitMinutes: 20, score: 2, maxScore: 7, pendingCount: 1 });
    expect(detail!.answers[q1!.id]).toMatchObject({ isCorrect: true, points: 2, grader: 'auto' });
    expect(detail!.answers[q2!.id]).toMatchObject({ isCorrect: false, points: 0, grader: 'auto' });
    expect(detail!.answers[q3!.id]).toMatchObject({ isCorrect: null, points: null, grader: null });

    // AI grade: points are clamped to the question's maximum.
    await practiceRepo.applyGrades(db, attemptId, [
      { questionId: q3!.id, points: 99, isCorrect: true, feedback: 'Good', grader: 'ai' },
      { questionId: 'unknown', points: 1, isCorrect: true, feedback: '', grader: 'ai' },
    ]);
    detail = await practiceRepo.getAttempt(db, attemptId);
    expect(detail!.answers[q3!.id]).toMatchObject({ points: 4, grader: 'ai', feedback: 'Good' });
    expect(detail!.attempt).toMatchObject({ score: 6, pendingCount: 0 });

    // Manual override keeps the AI feedback unless replaced.
    await practiceRepo.overrideAnswer(db, attemptId, q3!.id, { points: 2.5, isCorrect: false });
    detail = await practiceRepo.getAttempt(db, attemptId);
    expect(detail!.answers[q3!.id]).toMatchObject({ points: 2.5, isCorrect: false, grader: 'manual', feedback: 'Good' });
    expect(detail!.attempt.score).toBe(4.5);

    const summary = await practiceRepo.get(db, id);
    expect(summary).toMatchObject({ attemptCount: 1, openAttemptId: null });
    expect(summary!.bestRatio).toBeCloseTo(4.5 / 7);
    expect(summary!.lastRatio).toBeCloseTo(4.5 / 7);
    expect(await practiceRepo.listOpenAttempts(db)).toHaveLength(0);
  });

  it('checks a single answer in practice mode and a new response clears the grade', async () => {
    const db = await createTestDb();
    const id = await practiceRepo.create(db, exam(), { questions: [mcq()] });
    const [q] = await practiceRepo.listQuestions(db, id);
    const attemptId = await practiceRepo.startAttempt(db, id, { mode: 'practice', timeLimitMinutes: null });
    await practiceRepo.saveAnswer(db, attemptId, q!.id, '[1]');
    expect(await practiceRepo.checkAnswer(db, attemptId, q!.id)).toMatchObject({ isCorrect: true, points: 1 });
    let detail = await practiceRepo.getAttempt(db, attemptId);
    expect(detail!.answers[q!.id]).toMatchObject({ response: '[1]', grader: 'auto', points: 1 });
    await practiceRepo.saveAnswer(db, attemptId, q!.id, '[0]');
    detail = await practiceRepo.getAttempt(db, attemptId);
    expect(detail!.answers[q!.id]).toMatchObject({ response: '[0]', grader: null, points: null, feedback: '' });
  });

  it('tracks best and last score across attempts and lists history newest first', async () => {
    const db = await createTestDb();
    const id = await practiceRepo.create(db, exam(), { questions: [mcq(), tf()] });
    const [q1, q2] = await practiceRepo.listQuestions(db, id);
    const first = await practiceRepo.startAttempt(db, id, { mode: 'practice', timeLimitMinutes: null }, 1_000);
    await practiceRepo.saveAnswer(db, first, q1!.id, '[1]');
    await practiceRepo.saveAnswer(db, first, q2!.id, 'true');
    await practiceRepo.submitAttempt(db, first, 61_000);
    const second = await practiceRepo.startAttempt(db, id, { mode: 'practice', timeLimitMinutes: null }, 100_000);
    await practiceRepo.saveAnswer(db, second, q1!.id, '[1]');
    await practiceRepo.submitAttempt(db, second, 130_000);
    const s = await practiceRepo.get(db, id);
    expect(s).toMatchObject({ attemptCount: 2, bestRatio: 1, lastRatio: 0.5, lastAttemptAt: 130_000 });
    const history = await practiceRepo.listAttempts(db, id);
    expect(history.map((a) => a.id)).toEqual([second, first]);
    expect(history[1]).toMatchObject({ durationSeconds: 60, score: 2, maxScore: 2 });
    await practiceRepo.removeAttempt(db, first);
    expect(await practiceRepo.listAttempts(db, id)).toHaveLength(1);
  });

  it('computes weak topics from graded answers, weakest first, with filters', async () => {
    const db = await createTestDb();
    const course = await coursesRepo.create(db, { name: 'Analysis', code: '', professor: '', color: '#10B981', icon: 'sigma', semesterId: null });
    const id = await practiceRepo.create(db, exam({ courseId: course.id }), {
      questions: [mcq('Limits', 2), mcq('limits ', 2), tf('Series'), code('Recursion'), { ...tf(null), prompt: 'Untagged' }],
    });
    const other = await practiceRepo.create(db, exam(), { questions: [tf('Series')] });
    const qs = await practiceRepo.listQuestions(db, id);
    const attempt = await practiceRepo.startAttempt(db, id, { mode: 'simulation', timeLimitMinutes: null }, 1_000);
    await practiceRepo.saveAnswer(db, attempt, qs[0]!.id, '[1]'); // Limits right (2/2)
    await practiceRepo.saveAnswer(db, attempt, qs[1]!.id, '[0]'); // Limits wrong (0/2)
    await practiceRepo.saveAnswer(db, attempt, qs[2]!.id, 'true'); // Series right
    await practiceRepo.saveAnswer(db, attempt, qs[3]!.id, 'code'); // Recursion pending: excluded
    await practiceRepo.submitAttempt(db, attempt, 10_000);

    const [oq] = await practiceRepo.listQuestions(db, other);
    const otherAttempt = await practiceRepo.startAttempt(db, other, { mode: 'practice', timeLimitMinutes: null }, 50_000);
    await practiceRepo.saveAnswer(db, otherAttempt, oq!.id, 'false'); // Series wrong, unfiled exam
    await practiceRepo.submitAttempt(db, otherAttempt, 60_000);

    // An open attempt never counts.
    const open = await practiceRepo.startAttempt(db, id, { mode: 'practice', timeLimitMinutes: null });
    await practiceRepo.saveAnswer(db, open, qs[0]!.id, '[0]');
    await practiceRepo.checkAnswer(db, open, qs[0]!.id);

    const all = await practiceRepo.weakTopics(db);
    expect(all.map((t) => [t.topic.toLowerCase(), t.answered, t.correct, t.earned, t.possible])).toEqual([
      ['limits', 2, 1, 2, 4],
      ['series', 2, 1, 1, 2],
    ]);
    expect(all[0]!.accuracy).toBe(0.5);

    const forCourse = await practiceRepo.weakTopics(db, { courseId: course.id });
    expect(forCourse.map((t) => [t.topic.toLowerCase(), t.accuracy])).toEqual([
      ['limits', 0.5],
      ['series', 1],
    ]);
    expect(await practiceRepo.weakTopics(db, { since: 55_000 })).toMatchObject([{ topic: 'Series', answered: 1, accuracy: 0 }]);
    expect(await practiceRepo.weakTopics(db, { minAnswers: 3 })).toEqual([]);

    // Grading the pending code answer adds the topic.
    await practiceRepo.overrideAnswer(db, attempt, qs[3]!.id, { points: 1, isCorrect: false });
    const withCode = await practiceRepo.weakTopics(db, { courseId: course.id });
    expect(withCode[0]).toMatchObject({ topic: 'Recursion', accuracy: 0.25 });
  });

  it('deleting an exam cascades to questions, attempts and answers', async () => {
    const db = await createTestDb();
    const id = await practiceRepo.create(db, exam(), { questions: [mcq(), tf()] });
    const [q] = await practiceRepo.listQuestions(db, id);
    const attempt = await practiceRepo.startAttempt(db, id, { mode: 'practice', timeLimitMinutes: null });
    await practiceRepo.saveAnswer(db, attempt, q!.id, '[1]');
    await practiceRepo.submitAttempt(db, attempt);
    expect(await practiceRepo.answerCount(db, q!.id)).toBe(1);
    await practiceRepo.remove(db, id);
    const counts = await Promise.all(
      ['questions', 'exam_attempts', 'attempt_answers'].map((t) => db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`)),
    );
    expect(counts.map((c) => c!.n)).toEqual([0, 0, 0]);
  });

  it('keeps exams when their course is deleted (unfiled)', async () => {
    const db = await createTestDb();
    const course = await coursesRepo.create(db, { name: 'Physics', code: '', professor: '', color: '#10B981', icon: 'atom', semesterId: null });
    const id = await practiceRepo.create(db, exam({ courseId: course.id }), { questions: [tf()] });
    await coursesRepo.remove(db, course.id);
    expect(await practiceRepo.get(db, id)).toMatchObject({ courseId: null, courseName: null });
  });
});
