/**
 * @jest-environment node
 */
import { portfolioRepo, validatePortfolio, type PortfolioInput } from '@/database/repositories/portfolio';

import { createTestDb } from '../helpers/nodeDb';

const T = new Date(2026, 10, 1).getTime();
const base: PortfolioInput = { kind: 'derivation', title: ' Kinetic energy from work ', body: 'W = ∫F dx', collection: ' Mechanics ', courseId: null, conceptId: null, occurredAt: T };

describe('portfolio', () => {
  it('validates and stores trimmed entries, pinned first then newest', async () => {
    expect(validatePortfolio({ ...base, title: ' ' })).toMatch(/title/);
    const db = await createTestDb();
    const a = await portfolioRepo.create(db, base);
    const b = await portfolioRepo.create(db, { ...base, title: 'Later', occurredAt: T + 1000 });
    expect((await portfolioRepo.get(db, a))).toMatchObject({ title: 'Kinetic energy from work', collection: 'Mechanics' });
    expect((await portfolioRepo.list(db)).map((e) => e.id)).toEqual([b, a]);
    await portfolioRepo.setPinned(db, a, true);
    expect((await portfolioRepo.list(db)).map((e) => e.id)).toEqual([a, b]);
    expect(await portfolioRepo.collections(db)).toEqual(['Mechanics']);
    expect(await portfolioRepo.list(db, { kind: 'project' })).toEqual([]);
  });

  it('keeps one entry per source record', async () => {
    const db = await createTestDb();
    const a = await portfolioRepo.create(db, { ...base, sourceKind: 'lab_experiment', sourceId: 'x1' });
    const again = await portfolioRepo.create(db, { ...base, title: 'Again', sourceKind: 'lab_experiment', sourceId: 'x1' });
    expect(again).toBe(a);
  });

  it('reads milestones from records and hides the ones already kept', async () => {
    const db = await createTestDb();
    await db.runAsync("INSERT INTO lab_experiments (id, kind, title, schema, created_at, updated_at) VALUES ('l1', 'plot', 'Damped pendulum', '{}', ?, ?)", [T, T]);
    await db.runAsync("INSERT INTO achievement_unlocks (id, unlocked_at) VALUES ('first-hour', ?)", [T + 5]);
    await db.runAsync("INSERT INTO practice_exams (id, title, created_at, updated_at) VALUES ('e1', 'Mock midterm', ?, ?)", [T, T]);
    await db.runAsync("INSERT INTO exam_attempts (id, exam_id, started_at, submitted_at, score, max_score) VALUES ('a1', 'e1', ?, ?, 18, 20), ('a2', 'e1', ?, ?, 10, 20)", [T, T + 10, T, T + 20]);
    const titles = new Map([['first-hour', { title: 'First hour', description: 'Log one hour of study' }]]);
    const ms = await portfolioRepo.milestones(db, titles);
    expect(ms.map((m) => m.key).sort()).toEqual(['achievement:first-hour', 'exam_attempt:a1', 'lab_experiment:l1']);
    expect(ms.find((m) => m.sourceKind === 'exam_attempt')!.title).toBe('90% on Mock midterm');

    await portfolioRepo.create(db, { ...base, kind: 'simulation', title: 'Pendulum', sourceKind: 'lab_experiment', sourceId: 'l1' });
    expect((await portfolioRepo.milestones(db, titles)).map((m) => m.key)).not.toContain('lab_experiment:l1');
  });
});
