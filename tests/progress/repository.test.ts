import { progressRepo } from '@/database/repositories/progress';
import { studySessionsRepo } from '@/database/repositories/studySessions';
import { addDays, startOfDay } from '@/utils/date';

import { createTestDb } from '../helpers/nodeDb';

const NOW = new Date(2026, 10, 18, 15, 0).getTime();
const opts = { weekStartsOn: 1 as const, dailyGoalMinutes: 120, weeklyGoalMinutes: 600 };

async function study(db: Awaited<ReturnType<typeof createTestDb>>, at: number, minutes: number, kind: 'pomodoro' | 'manual' = 'pomodoro') {
  await studySessionsRepo.create(db, {
    courseId: null,
    kind,
    startedAt: at,
    endedAt: at + minutes * 60_000,
    durationSeconds: minutes * 60,
    goal: '',
    completed: true,
  });
}

describe('progressRepo', () => {
  it('groups real sessions into days and counts focus blocks', async () => {
    const db = await createTestDb();
    await study(db, NOW - 3600_000, 50);
    await study(db, NOW - 7200_000, 10);
    await study(db, addDays(NOW, -1), 30, 'manual');
    const days = await progressRepo.activity(db);
    expect(days).toHaveLength(2);
    const today = days.find((d) => d.day === startOfDay(NOW))!;
    expect(today.studyMinutes).toBe(60);
    expect(today.focusBlocks).toBe(1);
  });

  it('creates quests once per period and completes them exactly once', async () => {
    const db = await createTestDb();
    await progressRepo.ensureQuests(db, NOW, opts);
    await progressRepo.ensureQuests(db, NOW, opts);
    let quests = await progressRepo.currentQuests(db, NOW, 1);
    expect(quests.filter((q) => q.period === 'daily').map((q) => q.kind)).toEqual(['study_minutes', 'focus_blocks']);
    expect(quests.filter((q) => q.period === 'weekly').map((q) => q.kind)).toEqual(['study_days', 'week_minutes']);

    await study(db, NOW - 3 * 3600_000, 50);
    const first = await progressRepo.sync(db, NOW, opts);
    expect(first.quests.map((q) => q.kind)).toEqual(['study_minutes']);
    expect(first.achievements).toEqual([]);
    const balance = await progressRepo.balance(db);
    const again = await progressRepo.sync(db, NOW, opts);
    expect(again.quests).toHaveLength(0);
    expect(await progressRepo.balance(db)).toBe(balance);
    quests = await progressRepo.currentQuests(db, NOW, 1);
    expect(quests.find((q) => q.kind === 'study_minutes')!.status).toBe('completed');
  });

  it('dismissing a quest costs nothing and can be undone', async () => {
    const db = await createTestDb();
    await progressRepo.ensureQuests(db, NOW, opts);
    const [q] = await progressRepo.currentQuests(db, NOW, 1);
    await progressRepo.dismissQuest(db, q!.id);
    expect(await progressRepo.balance(db)).toBe(0);
    await progressRepo.restoreQuest(db, q!.id);
    expect((await progressRepo.currentQuests(db, NOW, 1))[0]!.status).toBe('active');
  });

  it('lowering a target lowers its reward', async () => {
    const db = await createTestDb();
    await progressRepo.ensureQuests(db, NOW, opts);
    const q = (await progressRepo.currentQuests(db, NOW, 1)).find((x) => x.kind === 'study_minutes')!;
    await progressRepo.setQuestTarget(db, q.id, 15);
    const edited = (await progressRepo.currentQuests(db, NOW, 1)).find((x) => x.id === q.id)!;
    expect(edited.target).toBe(15);
    expect(edited.reward).toBeLessThan(q.reward);
  });

  it('buys cosmetics only with earned Facets', async () => {
    const db = await createTestDb();
    await expect(progressRepo.purchase(db, 'banner-grid', NOW)).rejects.toThrow(/Needs 40 Facets/);
    await study(db, NOW - 5 * 3600_000, 95);
    await progressRepo.sync(db, NOW, opts);
    const before = await progressRepo.balance(db);
    expect(before).toBeGreaterThanOrEqual(40);
    await progressRepo.purchase(db, 'banner-grid', NOW);
    expect(await progressRepo.balance(db)).toBe(before - 40);
    await expect(progressRepo.purchase(db, 'banner-grid', NOW)).rejects.toThrow(/already/);
    await expect(progressRepo.setProfile(db, { banner: 'banner-circuit' })).rejects.toThrow(/not been unlocked/);
    await progressRepo.setProfile(db, { banner: 'banner-grid' });
    expect((await progressRepo.profile(db)).banner).toBe('banner-grid');
  });
});
