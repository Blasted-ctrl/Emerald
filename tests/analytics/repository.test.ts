/**
 * @jest-environment node
 */
import { analyticsRepo } from '@/database/repositories/analytics';
import { coursesRepo } from '@/database/repositories/courses';
import { practiceRepo } from '@/database/repositories/practice';
import { studySessionsRepo } from '@/database/repositories/studySessions';
import type { SqlDatabase } from '@/database/types';
import { loadAnalytics, type AnalyticsParams } from '@/features/analytics/queries';
import type { QuestionInput } from '@/features/practice/model';
import { addDays } from '@/utils/date';

import { createTestDb } from '../helpers/nodeDb';

const d = (y: number, m: number, day: number, h = 0, min = 0) => new Date(y, m - 1, day, h, min).getTime();
const H = 3600;
const NOW = d(2026, 12, 2, 15, 30); // Wednesday
const WEEK = { from: d(2026, 11, 30), to: d(2026, 12, 7) };

async function course(db: SqlDatabase, name: string, color = '#10B981') {
  return coursesRepo.create(db, { name, code: '', professor: '', color, icon: 'book-open', semesterId: null });
}

async function session(db: SqlDatabase, courseId: string | null, start: number, end: number, seconds = (end - start) / 1000) {
  return studySessionsRepo.create(db, { courseId, kind: 'manual', startedAt: start, endedAt: end, durationSeconds: seconds });
}

describe('analyticsRepo study time', () => {
  it('returns zero-filled days and nothing else for an empty database', async () => {
    const db = await createTestDb();
    expect(await analyticsRepo.dailySeconds(db, WEEK)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(await analyticsRepo.courseSeconds(db, WEEK)).toEqual([]);
    expect(await analyticsRepo.activeDays(db)).toEqual([]);
    expect(await analyticsRepo.firstActivity(db)).toBeNull();
  });

  it('splits sessions across midnight and clips them to the range', async () => {
    const db = await createTestDb();
    const calc = await course(db, 'Calculus');
    // Sunday 23:00 -> Monday 01:00: only the Monday hour is in this week.
    await session(db, calc.id, d(2026, 11, 29, 23), d(2026, 11, 30, 1));
    // Tuesday 23:30 -> Wednesday 00:30.
    await session(db, calc.id, d(2026, 12, 1, 23, 30), d(2026, 12, 2, 0, 30));
    // A paused session: 30 focused minutes over a 2-hour span, split proportionally.
    await session(db, null, d(2026, 12, 2, 23), d(2026, 12, 3, 1), 1800);
    // Outside the week.
    await session(db, calc.id, d(2026, 12, 8, 9), d(2026, 12, 8, 10));

    expect(await analyticsRepo.dailySeconds(db, WEEK)).toEqual([H, H / 2, H / 2 + 900, 900, 0, 0, 0]);

    const byCourse = await analyticsRepo.courseSeconds(db, WEEK);
    expect(byCourse).toEqual([
      { courseId: calc.id, name: 'Calculus', code: '', color: '#10B981', archived: false, seconds: 2 * H },
      { courseId: null, name: null, code: null, color: null, archived: false, seconds: 1800 },
    ]);
    // Per-course totals add up to the daily totals.
    const daily = await analyticsRepo.dailySeconds(db, WEEK);
    expect(byCourse.reduce((a, b) => a + b.seconds, 0)).toBe(daily.reduce((a, b) => a + b, 0));
  });

  it('filters by course and flags archived courses', async () => {
    const db = await createTestDb();
    const a = await course(db, 'Algebra');
    const b = await course(db, 'Biology', '#3B82F6');
    await session(db, a.id, d(2026, 12, 1, 9), d(2026, 12, 1, 10));
    await session(db, b.id, d(2026, 12, 1, 11), d(2026, 12, 1, 13));
    await coursesRepo.setArchived(db, b.id, true);

    expect(await analyticsRepo.dailySeconds(db, WEEK, { courseId: a.id })).toEqual([0, H, 0, 0, 0, 0, 0]);
    expect(await analyticsRepo.dailySeconds(db, WEEK, { courseId: null })).toEqual([0, 3 * H, 0, 0, 0, 0, 0]);
    const ranked = await analyticsRepo.courseSeconds(db, WEEK);
    expect(ranked.map((r) => [r.name, r.seconds, r.archived])).toEqual([
      ['Biology', 2 * H, true],
      ['Algebra', H, false],
    ]);
  });

  it('lists every day with study for streaks, including both sides of midnight', async () => {
    const db = await createTestDb();
    await session(db, null, d(2026, 11, 30, 23), d(2026, 12, 1, 1));
    await session(db, null, d(2026, 11, 30, 9), d(2026, 11, 30, 10));
    await session(db, null, d(2026, 10, 31, 9), d(2026, 10, 31, 9), 0); // zero-length: ignored
    expect(await analyticsRepo.activeDays(db)).toEqual([d(2026, 11, 30), d(2026, 12, 1)]);
  });
});

describe('analyticsRepo first activity', () => {
  it('takes the earliest session, review or submitted attempt, per course', async () => {
    const db = await createTestDb();
    const c = await course(db, 'Chemistry');
    await session(db, c.id, d(2026, 11, 10, 9), d(2026, 11, 10, 10));
    await db.runAsync("INSERT INTO flashcard_decks (id, course_id, name, created_at, updated_at) VALUES ('deck', NULL, 'Deck', 0, 0)");
    await db.runAsync("INSERT INTO flashcards (id, deck_id, front, back, due_at, created_at, updated_at) VALUES ('c1', 'deck', 'a', 'b', 0, 0, 0)");
    await db.runAsync(
      "INSERT INTO flashcard_reviews (id, card_id, rating, state, reviewed_at, elapsed_days, scheduled_days, stability, difficulty) VALUES ('r', 'c1', 3, 0, ?, 0, 0, 1, 5)",
      [d(2026, 10, 1, 8)],
    );
    expect(await analyticsRepo.firstActivity(db)).toBe(d(2026, 10, 1, 8));
    expect(await analyticsRepo.firstActivity(db, { courseId: c.id })).toBe(d(2026, 11, 10, 9));
  });
});

describe('analyticsRepo flashcards', () => {
  it('counts reviews in range, recall of review-stage cards, and current stages', async () => {
    const db = await createTestDb();
    const c = await course(db, 'Physics');
    await db.runAsync("INSERT INTO flashcard_decks (id, course_id, name, created_at, updated_at) VALUES ('d1', ?, 'Physics', 0, 0)", [c.id]);
    await db.runAsync("INSERT INTO flashcard_decks (id, course_id, name, created_at, updated_at) VALUES ('d2', NULL, 'Loose', 0, 0)");
    const card = (id: string, deck: string, state: number, stability: number, suspended = 0) =>
      db.runAsync(
        'INSERT INTO flashcards (id, deck_id, front, back, state, stability, suspended, due_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0)',
        [id, deck, 'f', 'b', state, stability, suspended],
      );
    await card('new', 'd1', 0, 0);
    await card('learn', 'd1', 1, 0.5);
    await card('relearn', 'd1', 3, 2);
    await card('young', 'd1', 2, 5);
    await card('master', 'd1', 2, 30);
    await card('edge', 'd1', 2, 21);
    await card('susp', 'd1', 2, 40, 1);
    await card('other', 'd2', 2, 40);
    let n = 0;
    const review = (cardId: string, rating: number, state: number, at: number) =>
      db.runAsync(
        'INSERT INTO flashcard_reviews (id, card_id, rating, state, reviewed_at, elapsed_days, scheduled_days, stability, difficulty) VALUES (?, ?, ?, ?, ?, 0, 0, 1, 5)',
        [`r${n++}`, cardId, rating, state, at],
      );
    await review('young', 3, 2, d(2026, 12, 1, 9));
    await review('master', 4, 2, d(2026, 12, 1, 9));
    await review('young', 1, 2, d(2026, 12, 2, 9)); // lapse
    await review('new', 1, 0, d(2026, 12, 2, 9)); // new card "Again" does not hurt recall
    await review('master', 3, 2, d(2026, 11, 20, 9)); // before the range
    await review('other', 3, 2, d(2026, 12, 2, 9)); // other deck

    const all = await analyticsRepo.flashcards(db, WEEK);
    expect(all).toEqual({
      reviews: 5,
      matureReviews: 4,
      maturePassed: 3,
      stages: { fresh: 1, learning: 2, young: 1, mastered: 3 },
      suspended: 1,
    });
    const physics = await analyticsRepo.flashcards(db, WEEK, { courseId: c.id });
    expect(physics).toMatchObject({ reviews: 4, matureReviews: 3, maturePassed: 2, stages: { mastered: 2 }, suspended: 1 });
  });
});

const mcq = (topic: string, points = 1): QuestionInput => ({
  prompt: 'Pick B',
  explanation: '',
  points,
  topic,
  key: { type: 'multiple_choice', options: ['A', 'B', 'C'], correct: [1] },
});
const code = (topic: string): QuestionInput => ({
  prompt: 'Write fib',
  explanation: '',
  points: 4,
  topic,
  key: { type: 'code', reference: 'def fib(n): ...', language: 'python' },
});

async function attempt(db: SqlDatabase, examId: string, responses: (string | null)[], at: number, submit = true) {
  const id = await practiceRepo.startAttempt(db, examId, { mode: 'practice', timeLimitMinutes: null }, at - 600_000);
  const questions = await practiceRepo.listQuestions(db, examId);
  for (let i = 0; i < questions.length; i++) await practiceRepo.saveAnswer(db, id, questions[i]!.id, responses[i] ?? null, at - 1000);
  if (submit) await practiceRepo.submitAttempt(db, id, at);
  return id;
}

describe('analyticsRepo practice', () => {
  it('returns graded attempts in range and counts ones awaiting grading', async () => {
    const db = await createTestDb();
    const c = await course(db, 'Statistics');
    const exam = await practiceRepo.create(
      db,
      { title: 'Quiz', description: '', courseId: c.id, timeLimitMinutes: null, difficulty: null },
      { questions: [mcq('Limits'), mcq('Series')] },
    );
    const written = await practiceRepo.create(
      db,
      { title: 'Coding', description: '', courseId: null, timeLimitMinutes: null, difficulty: null },
      { questions: [code('Recursion')] },
    );
    await attempt(db, exam, ['[1]', '[0]'], d(2026, 12, 1, 10)); // 1 of 2
    await attempt(db, exam, ['[1]', '[1]'], d(2026, 12, 2, 10)); // 2 of 2
    await attempt(db, exam, ['[1]', '[1]'], d(2026, 11, 20, 10)); // before the range
    await attempt(db, exam, ['[1]', '[1]'], d(2026, 12, 2, 11), false); // still open
    await attempt(db, written, ['def fib(n): return n'], d(2026, 12, 2, 12)); // needs AI/manual grading

    const all = await analyticsRepo.practice(db, WEEK);
    expect(all.awaitingGrading).toBe(1);
    expect(all.attempts.map((a) => [a.examTitle, a.score, a.maxScore])).toEqual([
      ['Quiz', 1, 2],
      ['Quiz', 2, 2],
    ]);
    expect((await analyticsRepo.practice(db, WEEK, { courseId: c.id })).awaitingGrading).toBe(0);
  });

  it('reports topic accuracy since the start of the range with a minimum sample', async () => {
    const db = await createTestDb();
    const exam = await practiceRepo.create(
      db,
      { title: 'Quiz', description: '', courseId: null, timeLimitMinutes: null, difficulty: null },
      { questions: [mcq('Limits'), mcq('Series')] },
    );
    await attempt(db, exam, ['[1]', '[0]'], d(2026, 12, 1, 10));
    await attempt(db, exam, ['[1]', '[0]'], d(2026, 12, 1, 11));
    await attempt(db, exam, ['[1]', '[1]'], d(2026, 12, 2, 10));
    await attempt(db, exam, ['[0]', '[0]'], d(2026, 11, 1, 10)); // earlier: excluded

    const topics = await analyticsRepo.topics(db, WEEK, { minAnswers: 3 });
    expect(topics.map((t) => [t.topic, t.answered, Math.round(t.accuracy * 100)])).toEqual([
      ['Series', 3, 33],
      ['Limits', 3, 100],
    ]);
    expect(await analyticsRepo.topics(db, WEEK, { minAnswers: 4 })).toEqual([]);
  });
});

describe('analyticsRepo workload', () => {
  it('lists open deadlines and exams ahead for active courses', async () => {
    const db = await createTestDb();
    const c = await course(db, 'History');
    const old = await course(db, 'Old');
    const insert = (id: string, courseId: string, due: number | null, status = 'todo') =>
      db.runAsync(
        'INSERT INTO assignments (id, course_id, title, due_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, 0)',
        [id, courseId, id, due, status],
      );
    await insert('soon', c.id, d(2026, 12, 4, 9));
    await insert('later', c.id, d(2026, 12, 20, 9)); // beyond 14 days
    await insert('done', c.id, d(2026, 12, 5, 9), 'done');
    await insert('late', c.id, d(2026, 11, 28, 9));
    await insert('undated', c.id, null);
    await insert('archived', old.id, d(2026, 12, 5, 9));
    const exam = (id: string, courseId: string, at: number) =>
      db.runAsync('INSERT INTO exams (id, course_id, title, starts_at, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)', [id, courseId, id, at]);
    await exam('final', c.id, d(2026, 12, 18, 9));
    await exam('far', c.id, d(2027, 1, 15, 9));
    await exam('past', c.id, d(2026, 11, 18, 9));
    await exam('archivedExam', old.id, d(2026, 12, 10, 9));
    await coursesRepo.setArchived(db, old.id, true);

    const w = await analyticsRepo.workload(db, NOW);
    expect(w.assignments.map((a) => a.id)).toEqual(['soon']);
    expect(w.assignments[0]).toMatchObject({ courseName: 'History', courseColor: '#10B981', at: d(2026, 12, 4, 9) });
    expect(w.overdue).toBe(1);
    expect(w.undated).toBe(1);
    expect(w.exams.map((e) => e.id)).toEqual(['final']);
    expect((await analyticsRepo.workload(db, NOW, { courseId: old.id })).assignments).toEqual([]);
  });
});

describe('analyticsRepo semesters', () => {
  it('finds a dated semester containing today, preferring the current one', async () => {
    const db = await createTestDb();
    const ins = (id: string, start: number | null, end: number | null) =>
      db.runAsync('INSERT INTO semesters (id, name, start_date, end_date, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)', [id, id, start, end]);
    await ins('undated', null, null);
    expect(await analyticsRepo.semesterFor(db, NOW)).toBeNull();
    await ins('fall', d(2026, 9, 1), d(2026, 12, 20));
    await ins('overlap', d(2026, 10, 1), d(2027, 2, 1));
    await ins('spring', d(2026, 2, 1), d(2026, 6, 1));
    expect((await analyticsRepo.semesterFor(db, NOW))?.id).toBe('overlap');
    expect(await analyticsRepo.semesterFor(db, NOW, 'fall')).toEqual({ id: 'fall', name: 'fall', start: d(2026, 9, 1), end: d(2026, 12, 20) });
    // Last day of a semester still counts.
    expect((await analyticsRepo.semesterFor(db, d(2026, 6, 1, 18), 'spring'))?.id).toBe('spring');
  });
});

describe('loadAnalytics', () => {
  const params: AnalyticsParams = {
    period: 'week',
    courseId: null,
    weekStartsOn: 1,
    dailyGoalMinutes: 60,
    weeklyGoalMinutes: 300,
    currentSemesterId: null,
  };

  it('reports honest zeros on an empty database', async () => {
    const db = await createTestDb();
    for (const period of ['week', 'month', 'term', 'all'] as const) {
      const a = await loadAnalytics(db, { ...params, period }, NOW);
      expect(a.study.total).toBe(0);
      expect(a.courses.items).toEqual([]);
      expect(a.consistency).toMatchObject({ current: 0, longest: 0, everStudied: false, activeDays: 0 });
      expect(a.flashcards).toMatchObject({ reviews: 0, recall: null, totalCards: 0 });
      expect(a.practice).toMatchObject({ attempts: 0, average: null, best: null, trend: [], strong: [], weak: [] });
      expect(a.workload.assignments).toEqual([]);
      expect(a.consistency.heatmap).toHaveLength(12);
    }
  });

  it('puts the pieces together for a week with study', async () => {
    const db = await createTestDb();
    const c = await course(db, 'Calculus');
    // Last week Monday-Wednesday: 1h total, this week Monday-Wednesday: 3h 30m.
    await session(db, c.id, d(2026, 11, 23, 9), d(2026, 11, 23, 10));
    await session(db, c.id, d(2026, 11, 27, 9), d(2026, 11, 27, 12)); // Friday: not in the comparison
    await session(db, c.id, d(2026, 11, 30, 9), d(2026, 11, 30, 11));
    await session(db, null, d(2026, 12, 1, 23, 30), d(2026, 12, 2, 0, 30));
    await session(db, c.id, d(2026, 12, 2, 8), d(2026, 12, 2, 8, 30));

    const a = await loadAnalytics(db, params, NOW);
    expect(a.window.range).toEqual(WEEK);
    expect(a.study.total).toBe(3.5 * H);
    expect(a.study.delta).toMatchObject({ previous: H, diff: 2.5 * H });
    expect(a.study.buckets.map((b) => b.seconds)).toEqual([2 * H, 1800, 3600, 0, 0, 0, 0]);
    expect(a.study.goalDays).toEqual({ met: 2, days: 3 });
    expect(a.study.weeklyGoal).toMatchObject({ thisWeek: 3.5 * H, goalSeconds: 5 * H });
    expect(a.courses.items.map((i) => [i.name, i.seconds])).toEqual([
      ['Calculus', 2.5 * H],
      [null, H],
    ]);
    expect(a.consistency).toMatchObject({ current: 3, longest: 3, activeDays: 3, elapsedDays: 3 });
    const lastWeek = a.consistency.heatmap[11]!;
    expect(lastWeek.cells.slice(0, 3).map((c2) => c2.seconds)).toEqual([2 * H, 1800, 3600]);

    // Filtering by course narrows study time but keeps the per-course ranking.
    const filtered = await loadAnalytics(db, { ...params, courseId: c.id }, NOW);
    expect(filtered.study.total).toBe(2.5 * H);
    expect(filtered.courses.items).toHaveLength(2);
  });

  it('starts all-time at the first activity', async () => {
    const db = await createTestDb();
    await session(db, null, d(2026, 10, 10, 9), d(2026, 10, 10, 10));
    const a = await loadAnalytics(db, { ...params, period: 'all' }, NOW);
    expect(a.window.range.from).toBe(d(2026, 10, 10));
    expect(a.window.previous).toBeNull();
    expect(a.study.delta).toBeNull();
    expect(a.study.total).toBe(H);
    expect(a.window.range.to).toBe(addDays(d(2026, 12, 2), 1));
  });
});
