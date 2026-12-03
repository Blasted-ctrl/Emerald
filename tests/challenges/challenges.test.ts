/**
 * @jest-environment node
 */
import { challengesRepo } from '@/database/repositories/challenges';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { recallRepo } from '@/database/repositories/recall';
import { buildCampaign, loadCampaignInputs, type CampaignInput } from '@/features/challenges/campaign';
import { dailyChallenge, dateKey, DIFFICULTIES, hashSeed } from '@/features/challenges/generators';
import { expectedText, scoreNumeric } from '@/features/drills/scoring';
import type { NumericItem } from '@/features/drills/types';

import { createTestDb } from '../helpers/nodeDb';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const T = new Date(2026, 11, 3, 12).getTime();

/** Simpson's rule, for checking integrals independently of the generator. */
function simpson(f: (x: number) => number, a: number, b: number, n = 2000): number {
  const h = (b - a) / n;
  let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2);
  return (s * h) / 3;
}

describe('daily challenge generators', () => {
  it('is the same for a given day and difficulty, and differs between days', () => {
    expect(dailyChallenge('2026-12-03', 'medium')).toEqual(dailyChallenge('2026-12-03', 'medium'));
    expect(dailyChallenge('2026-12-03', 'hard').map((i) => i.id)).not.toEqual(dailyChallenge('2026-12-04', 'hard').map((i) => i.id));
    expect(hashSeed('a')).not.toBe(hashSeed('b'));
    expect(dateKey(T)).toBe('2026-12-03');
  });

  it('has the stated size per difficulty, with no repeated problem', () => {
    for (let d = 0; d < 60; d++) {
      const day = dateKey(T + d * DAY);
      const sizes = DIFFICULTIES.map((diff) => dailyChallenge(day, diff));
      expect(sizes.map((s) => s.length)).toEqual([4, 5, 6]);
      for (const s of sizes) expect(new Set(s.map((i) => i.id)).size).toBe(s.length);
    }
  });

  it('gives finite answers that score full credit for themselves', () => {
    for (let d = 0; d < 120; d++) {
      for (const diff of DIFFICULTIES) {
        for (const item of dailyChallenge(dateKey(T + d * DAY), diff)) {
          if (item.kind !== 'numeric') continue;
          expect(Number.isFinite(item.answer)).toBe(true);
          expect(scoreNumeric(item, item.answer)).toBe(1);
          expect(expectedText(item)).toBeTruthy();
          expect(item.prompt).not.toMatch(/undefined|NaN/);
        }
      }
    }
  });

  it('computes answers that agree with independent checks', () => {
    const seen = new Set<string>();
    for (let d = 0; d < 365; d++) {
      for (const diff of DIFFICULTIES) {
        for (const item of dailyChallenge(dateKey(T + d * DAY), diff)) {
          if (item.kind !== 'numeric') continue;
          const n = item as NumericItem;
          const [kind, ...p] = n.id.split('-');
          const args = p.map(Number);
          seen.add(kind!);
          if (kind === 'byparts') expect(Math.abs(simpson((x) => x * Math.exp(x), 0, args[0]!) - n.answer)).toBeLessThan(1e-5);
          if (kind === 'integral') {
            const m = /^integral-(\d+)-(-?\d+)-(\d+)$/.exec(n.id)!;
            expect(simpson((x) => Number(m[1]) * x + Number(m[2]), 0, Number(m[3]))).toBeCloseTo(n.answer, 6);
          }
          if (kind === 'chain') {
            const [a, b, k] = args as [number, number, number];
            const g = (x: number) => (a * x + b) ** k;
            expect((g(1e-6) - g(-1e-6)) / 2e-6).toBeCloseTo(n.answer, 3);
          }
          if (kind === 'dice') {
            let ways = 0;
            for (let i = 1; i <= 6; i++) for (let j = 1; j <= 6; j++) if (i + j === args[0]) ways++;
            expect(n.answer).toBeCloseTo(ways / 36, 10);
          }
          if (kind === 'rc') {
            const [R, C, pr] = args as [number, number, number];
            // Plug the answer back in: the charge fraction at t is p.
            expect(1 - Math.exp(-n.answer / (R * C))).toBeCloseTo(pr, 4);
          }
          if (kind === 'geometric') {
            const [a, m] = args as [number, number];
            let s = 0;
            for (let k = 0; k < 200; k++) s += a * (1 / m) ** k;
            expect(Math.abs(s - n.answer)).toBeLessThan(0.01);
          }
          if (kind === 'bayes') expect(n.answer).toBeGreaterThan(0);
        }
      }
    }
    expect([...seen]).toEqual(expect.arrayContaining(['byparts', 'integral', 'chain', 'dice', 'rc', 'geometric', 'bayes']));
  });
});

describe('challenge results', () => {
  it('keeps the best score per day and difficulty', async () => {
    const db = await createTestDb();
    await challengesRepo.record(db, { day: '2026-12-03', difficulty: 'easy', score: 0.5, items: 4, durationMs: 1000 }, T);
    await challengesRepo.record(db, { day: '2026-12-03', difficulty: 'easy', score: 0.25, items: 4, durationMs: 900 }, T + 10);
    await challengesRepo.record(db, { day: '2026-12-03', difficulty: 'easy', score: 1, items: 4, durationMs: 800 }, T + 20);
    await challengesRepo.record(db, { day: '2026-12-05', difficulty: 'hard', score: 0.9, items: 6, durationMs: null }, T + 30);
    const week = await challengesRepo.between(db, '2026-12-01', '2026-12-04');
    expect(week).toEqual([{ day: '2026-12-03', difficulty: 'easy', score: 1, items: 4, durationMs: 800, completedAt: T + 20 }]);
    expect(await challengesRepo.total(db)).toBe(2);
    await expect(challengesRepo.record(db, { day: '2026-12-03', difficulty: 'easy', score: 2, items: 4, durationMs: null })).rejects.toThrow();
  });
});

describe('campaigns', () => {
  const input: CampaignInput = {
    examId: 'x',
    title: 'Midterm',
    courseName: 'Calculus',
    courseColor: null,
    startsAt: T + 10 * DAY,
    scopedTopics: 0,
    concepts: 4,
    conceptsWithEvidence: 3,
    submittedAttempts: 1,
    bestShare: 0.7,
    openMistakes: 1,
    totalMistakes: 4,
    lastRecallAt: null,
  };

  it('reads each stage from the records and keeps the final recall closed until three days out', () => {
    const c = buildCampaign(input, T);
    const byId = Object.fromEntries(c.stages.map((s) => [s.id, s]));
    expect(c.daysLeft).toBe(10);
    expect(byId.scope!.done).toBe(true);
    expect(byId.evidence).toMatchObject({ done: false, progress: 0.75 });
    expect(byId.practice!.done).toBe(true);
    expect(byId.mistakes).toMatchObject({ done: false, progress: 0.75 });
    expect(byId.mock!.done).toBe(false);
    expect(byId.final).toMatchObject({ done: false, locked: true });
    expect(c.done).toBe(2);

    const late = buildCampaign({ ...input, conceptsWithEvidence: 4, openMistakes: 0, bestShare: 0.85, lastRecallAt: T + 8 * DAY }, T + 8 * DAY);
    expect(late.done).toBe(6);
    expect(late.stages.every((s) => !s.locked)).toBe(true);
  });

  it('loads inputs for upcoming exams from the database', async () => {
    const db = await createTestDb();
    await db.runAsync("INSERT INTO courses (id, name, code, color, created_at, updated_at) VALUES ('c1', 'Calculus II', 'MATH 152', '#10B981', ?, ?)", [T, T]);
    await db.runAsync("INSERT INTO exams (id, course_id, title, starts_at, created_at, updated_at) VALUES ('e1', 'c1', 'Midterm 2', ?, ?, ?), ('e2', 'c1', 'Final', ?, ?, ?)", [
      T + 6 * DAY,
      T,
      T,
      T + 90 * DAY,
      T,
      T,
    ]);
    await db.runAsync("INSERT INTO concepts (id, course_id, name, created_at, updated_at) VALUES ('k1', 'c1', 'Limits', ?, ?), ('k2', 'c1', 'Series', ?, ?)", [T, T, T, T]);
    await db.runAsync(
      "INSERT INTO learning_evidence (id, concept_id, source_kind, occurred_at, outcome, kind, created_at) VALUES ('v1', 'k1', 'manual', ?, 1, 'recall', ?)",
      [T - DAY, T],
    );
    await db.runAsync("INSERT INTO practice_exams (id, course_id, title, created_at, updated_at) VALUES ('p1', 'c1', 'Mock', ?, ?)", [T, T]);
    await db.runAsync("INSERT INTO exam_attempts (id, exam_id, started_at, submitted_at, score, max_score) VALUES ('a1', 'p1', ?, ?, 15, 20)", [T, T]);
    const [c, ...rest] = await loadCampaignInputs(db, T);
    expect(rest).toEqual([]);
    expect(c).toMatchObject({ examId: 'e1', concepts: 2, conceptsWithEvidence: 1, submittedAttempts: 1, bestShare: 0.75, openMistakes: 0, lastRecallAt: T - DAY });

    // Reviewing a covered note in one of the course's notebooks counts as recall too.
    const nb = await notebooksRepo.create(db, { title: 'Limits notes', courseId: 'c1', paperTemplate: 'lined' }, T);
    const [page] = await notebooksRepo.listPages(db, nb);
    const cover = await recallRepo.create(db, { notebookId: nb, pageId: page!.id, x: 10, y: 10, width: 50, height: 20 }, T);
    await recallRepo.review(db, cover, 3, T - HOUR);
    const [after] = await loadCampaignInputs(db, T);
    expect(after!.lastRecallAt).toBe(T - HOUR);
  });
});

describe('challenge display', () => {
  it('shows answers without floating-point noise', () => {
    for (let d = 0; d < 365; d++) {
      for (const item of dailyChallenge(dateKey(T + d * DAY), 'easy')) {
        expect(expectedText(item)).not.toMatch(/\d\.\d*0000000\d|99999999/);
      }
    }
  });
});
