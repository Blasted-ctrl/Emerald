/**
 * Development only. Fills an empty database with a small, realistic semester
 * so screens can be checked in the browser preview. Never reached in a
 * production build: the hook is installed only when __DEV__ is true, on web,
 * and the app never calls it itself.
 */
import { Platform } from 'react-native';

import { db } from '@/database/client';
import { assignmentsRepo } from '@/database/repositories/assignments';
import { coursesRepo } from '@/database/repositories/courses';
import { examsRepo } from '@/database/repositories/exams';
import { flashcardsRepo } from '@/database/repositories/flashcards';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { portfolioRepo } from '@/database/repositories/portfolio';
import { studySessionsRepo } from '@/database/repositories/studySessions';
import { workspacesRepo } from '@/database/repositories/workspaces';
import { useDataStore, type Table } from '@/stores/dataStore';
import { addDays, atMinutes, startOfDay } from '@/utils/date';

const DAY = 86_400_000;
const ALL: Table[] = [
  'courses',
  'meetings',
  'assignments',
  'exams',
  'sessions',
  'flashcards',
  'knowledge',
  'topics',
  'progress',
];

export async function seedPreview(now = Date.now()): Promise<string> {
  const d = db();
  const existing = await d.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM courses');
  if ((existing?.n ?? 0) > 0) return 'Database already has courses; nothing added.';
  const today = startOfDay(now);

  const calc = await coursesRepo.create(
    d,
    {
      name: 'Calculus II',
      code: 'MATH 152',
      professor: 'Dr. Okafor',
      color: '#10B981',
      icon: 'sigma',
    },
    now,
  );
  const phys = await coursesRepo.create(
    d,
    {
      name: 'Classical Mechanics',
      code: 'PHYS 201',
      professor: 'Dr. Lindqvist',
      color: '#38BDF8',
      icon: 'book-open',
    },
    now,
  );
  const wd = new Date(now).getDay();
  await coursesRepo.replaceMeetings(d, calc.id, [
    {
      weekday: wd,
      startMinute: 9 * 60,
      endMinute: 10 * 60 + 15,
      location: 'Hall B 104',
      kind: 'lecture',
    },
    {
      weekday: (wd + 2) % 7,
      startMinute: 9 * 60,
      endMinute: 10 * 60 + 15,
      location: 'Hall B 104',
      kind: 'lecture',
    },
  ]);
  await coursesRepo.replaceMeetings(d, phys.id, [
    {
      weekday: wd,
      startMinute: 14 * 60,
      endMinute: 15 * 60 + 50,
      location: 'Physics Lab 2',
      kind: 'lab',
    },
  ]);

  await assignmentsRepo.create(
    d,
    {
      courseId: calc.id,
      title: 'Problem set 7: series tests',
      dueAt: atMinutes(addDays(today, 2), 23 * 60 + 59),
      priority: 2,
    },
    now,
  );
  await assignmentsRepo.create(
    d,
    {
      courseId: phys.id,
      title: 'Lab report: damped pendulum',
      dueAt: atMinutes(addDays(today, 5), 17 * 60),
    },
    now,
  );
  await examsRepo.create(
    d,
    {
      courseId: calc.id,
      title: 'Midterm 2',
      startsAt: atMinutes(addDays(today, 6), 10 * 60),
      durationMinutes: 90,
      location: 'Hall A',
      weightPercent: 25,
    },
    now,
  );

  const deck = await flashcardsRepo.createDeck(
    d,
    { name: 'Series convergence', courseId: calc.id },
    now - 10 * DAY,
  );
  await flashcardsRepo.createCards(
    d,
    deck,
    [
      {
        front: 'Ratio test: when is it inconclusive?',
        back: 'When the limit of |a(n+1)/a(n)| equals 1.',
      },
      { front: 'p-series converges when', back: 'p > 1' },
      {
        front: 'Alternating series test conditions',
        back: 'Terms decrease in size and tend to 0.',
      },
      { front: 'Geometric series sum', back: 'a / (1 - r) for |r| < 1' },
    ],
    now - 10 * DAY,
  );

  const limits = await knowledgeRepo.createConcept(
    d,
    {
      name: 'Limits',
      description: 'Behaviour of a function near a point.',
      domain: 'math',
      courseId: calc.id,
      topicId: null,
    },
    now,
  );
  const series = await knowledgeRepo.createConcept(
    d,
    {
      name: 'Series convergence',
      description: 'When an infinite sum has a finite value.',
      domain: 'math',
      courseId: calc.id,
      topicId: null,
    },
    now,
  );
  const ratio = await knowledgeRepo.createConcept(
    d,
    {
      name: 'Ratio test',
      description: 'Convergence from the ratio of successive terms.',
      domain: 'math',
      courseId: calc.id,
      topicId: null,
    },
    now,
  );
  const shm = await knowledgeRepo.createConcept(
    d,
    {
      name: 'Simple harmonic motion',
      description: 'Motion under a restoring force proportional to displacement.',
      domain: 'physics',
      courseId: phys.id,
      topicId: null,
    },
    now,
  );
  await knowledgeRepo.addEdge(
    d,
    {
      fromId: limits,
      toId: series,
      type: 'prerequisite_of',
      explanation: 'Convergence of a series is defined as the limit of its partial sums.',
      confidence: 0.9,
    },
    now,
  );
  await knowledgeRepo.addEdge(
    d,
    {
      fromId: series,
      toId: ratio,
      type: 'prerequisite_of',
      explanation: 'The ratio test is one way to decide whether a series converges.',
      confidence: 0.8,
    },
    now,
  );

  const evidence = async (
    conceptId: string,
    kind: 'recall' | 'procedure' | 'explanation',
    outcome: number,
    daysAgo: number,
  ) =>
    knowledgeRepo.addEvidence(
      d,
      {
        conceptId,
        sourceKind: 'self_check',
        occurredAt: now - daysAgo * DAY,
        outcome,
        independent: true,
        hintsUsed: 0,
        kind,
        difficulty: null,
        confidence: null,
        delayDays: null,
      },
      now,
    );
  await evidence(series, 'procedure', 0, 9);
  await evidence(series, 'procedure', 0.5, 6);
  await evidence(series, 'recall', 0, 3);
  await evidence(limits, 'procedure', 1, 12);
  await evidence(limits, 'explanation', 1, 8);
  await evidence(shm, 'recall', 1, 4);

  await knowledgeRepo.createMistake(
    d,
    {
      problem: 'Applied the ratio test to the harmonic series and concluded it converges',
      attempt: 'Limit of the ratio is 1, so it converges.',
      incorrectStep: 'Treated a ratio limit of 1 as convergence.',
      correctReasoning:
        'A limit of 1 is inconclusive; compare with the p-series p = 1, which diverges.',
      suspectedCause: 'Mixed up the inconclusive case with the convergent case.',
      errorType: 'concept',
      courseId: calc.id,
      conceptIds: [ratio],
      sources: [],
      occurredAt: now - 5 * DAY,
      nextReviewAt: now - DAY,
    },
    now - 5 * DAY,
  );

  for (let i = 1; i <= 4; i++) {
    const start = atMinutes(addDays(today, -i), 19 * 60);
    const secs = (25 + i * 10) * 60;
    await studySessionsRepo.create(d, {
      courseId: i % 2 ? calc.id : phys.id,
      kind: 'pomodoro',
      startedAt: start,
      endedAt: start + secs * 1000,
      durationSeconds: secs,
      completed: true,
    });
  }
  const start = now - 50 * 60_000;
  await studySessionsRepo.create(d, {
    courseId: calc.id,
    kind: 'pomodoro',
    startedAt: start,
    endedAt: start + 25 * 60_000,
    durationSeconds: 25 * 60,
    completed: true,
    goal: 'Series tests',
  });

  useDataStore.getState().invalidate(...ALL);
  return 'Preview data added.';
}

/** Adds a few portfolio entries when the portfolio is empty. */
export async function seedPortfolio(now = Date.now()): Promise<string> {
  const d = db();
  const n = await d.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM portfolio_entries');
  if ((n?.n ?? 0) > 0) return 'Portfolio already has entries.';
  const course = await d.getFirstAsync<{ id: string }>(
    "SELECT id FROM courses WHERE code = 'MATH 152'",
  );
  const phys = await d.getFirstAsync<{ id: string }>(
    "SELECT id FROM courses WHERE code = 'PHYS 201'",
  );
  const entries = [
    {
      kind: 'derivation',
      title: 'Ratio test from the geometric series',
      body: 'Compared the tail with a geometric series of ratio r < 1 and bounded the remainder; the limit form follows from choosing r between L and 1.',
      courseId: course?.id ?? null,
      collection: 'Series',
      occurredAt: now - 2 * DAY,
    },
    {
      kind: 'simulation',
      title: 'Damped pendulum against the small-angle model',
      body: 'Ran the Lab pendulum at 10°, 30° and 60°. The period drifts above 2π√(L/g) by about 7% at 60°.',
      courseId: phys?.id ?? null,
      collection: 'Lab work',
      occurredAt: now - 9 * DAY,
    },
    {
      kind: 'solution',
      title: 'Problem set 6, question 4: conditional convergence',
      body: 'Showed the alternating harmonic series rearranges to any sum; used the Riemann rearrangement argument with partial sums.',
      courseId: course?.id ?? null,
      collection: 'Series',
      occurredAt: now - 34 * DAY,
    },
    {
      kind: 'explanation',
      title: 'Why energy is conserved in SHM',
      body: 'Wrote a one-page explanation for the study group: the restoring force is conservative, so kinetic and potential energy trade without loss.',
      courseId: phys?.id ?? null,
      collection: '',
      occurredAt: now - 40 * DAY,
    },
  ] as const;
  for (const e of entries) await portfolioRepo.create(d, { ...e, conceptId: null }, now);
  const first = await d.getFirstAsync<{ id: string }>(
    'SELECT id FROM portfolio_entries ORDER BY occurred_at DESC LIMIT 1',
  );
  if (first) await portfolioRepo.setPinned(d, first.id, true);
  useDataStore.getState().invalidate('portfolio');
  return 'Portfolio entries added.';
}

export async function seedWorkspaces(now = Date.now()): Promise<string> {
  const d = db();
  if ((await workspacesRepo.list(d)).length) return 'Workspaces already exist.';
  const course = await d.getFirstAsync<{ id: string }>(
    "SELECT id FROM courses WHERE code = 'MATH 152'",
  );
  const nb = await d.getFirstAsync<{ id: string }>(
    'SELECT id FROM notebooks ORDER BY updated_at DESC LIMIT 1',
  );
  const doc = await d.getFirstAsync<{ id: string }>(
    'SELECT id FROM documents ORDER BY updated_at DESC LIMIT 1',
  );
  const notebook = nb ? { kind: 'notebook' as const, id: nb.id } : null;
  const document = doc ? { kind: 'document' as const, id: doc.id } : null;
  const a = await workspacesRepo.create(
    d,
    {
      name: 'Series lectures',
      template: 'lecture',
      left: document,
      right: notebook,
      ratio: 0.55,
      tools: ['focus', 'formulas'],
      courseId: course?.id ?? null,
    },
    now - 3 * DAY,
  );
  await workspacesRepo.create(
    d,
    {
      name: 'Problem set working',
      template: 'math',
      left: notebook,
      right: { kind: 'tutor', id: 'new' },
      ratio: 0.6,
      tools: ['formulas', 'verify', 'stuck'],
      courseId: course?.id ?? null,
    },
    now - DAY,
  );
  await workspacesRepo.create(
    d,
    {
      name: 'Midterm past papers',
      template: 'exam',
      left: null,
      right: null,
      ratio: 0.45,
      tools: ['focus', 'stuck', 'formulas'],
      courseId: null,
    },
    now - 5 * DAY,
  );
  await workspacesRepo.markOpened(d, a, now - 2 * 3_600_000);
  useDataStore.getState().invalidate('workspaces');
  return 'Workspaces added.';
}

/** Exposes the seeder to the browser console in development builds only. */
export function installPreviewSeed() {
  if (!__DEV__ || Platform.OS !== 'web') return;
  (globalThis as { __emeraldSeed?: () => Promise<string> }).__emeraldSeed = async () => {
    const base = await seedPreview();
    return `${base} ${await seedPortfolio()} ${await seedWorkspaces()}`;
  };
}
