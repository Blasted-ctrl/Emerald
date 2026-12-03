import {
  ACHIEVEMENTS,
  RANKS,
  XP_CAPS,
  clampTarget,
  questProgress,
  rankFor,
  rewardFor,
  suggestQuests,
  totalXp,
  xpForDay,
  type DayActivity,
} from '@/features/progress/rules';

const day = (over: Partial<DayActivity> = {}): DayActivity => ({
  day: 0,
  studyMinutes: 0,
  focusBlocks: 0,
  reviews: 0,
  attempts: [],
  questionsAnswered: 0,
  ...over,
});

describe('XP', () => {
  it('counts minutes, reviews and attempts', () => {
    expect(xpForDay(day({ studyMinutes: 50, reviews: 30, attempts: [{ score: 0.5 }] }))).toEqual({
      study: 50,
      reviews: 30,
      practice: 30,
      total: 110,
    });
  });

  it('caps each source per day so repetition cannot farm XP', () => {
    const x = xpForDay(day({ studyMinutes: 900, reviews: 5000, attempts: Array.from({ length: 10 }, () => ({ score: 1 })) }));
    expect(x.study).toBe(XP_CAPS.studyMinutesPerDay);
    expect(x.reviews).toBe(XP_CAPS.reviewsPerDay);
    expect(x.practice).toBe(XP_CAPS.attemptsPerDay * 40);
  });

  it('sums across days and treats ungraded attempts as finished only', () => {
    expect(totalXp([day({ studyMinutes: 10 }), day({ attempts: [{ score: null }] })]).total).toBe(30);
  });
});

describe('ranks', () => {
  it('starts at Seed and climbs by milestones', () => {
    expect(rankFor(0).rank.id).toBe('seed');
    expect(rankFor(299).rank.id).toBe('seed');
    expect(rankFor(300).rank.id).toBe('sprout');
    expect(rankFor(40000).rank.id).toBe('luminary');
    expect(rankFor(40000).next).toBeNull();
    expect(rankFor(750).progress).toBeCloseTo(0.5);
  });

  it('are strictly increasing', () => {
    for (let i = 1; i < RANKS.length; i++) expect(RANKS[i]!.minXp).toBeGreaterThan(RANKS[i - 1]!.minXp);
  });
});

describe('quests', () => {
  const ctx = { dailyGoalMinutes: 120, weeklyGoalMinutes: 600, cardCount: 0, questionCount: 0, recentDailyMinutes: 0 };

  it('only suggests quests for material the student has', () => {
    const daily = suggestQuests('daily', ctx).map((q) => q.kind);
    expect(daily).not.toContain('reviews');
    expect(daily).not.toContain('questions');
    expect(daily).toContain('study_minutes');
    const withCards = suggestQuests('daily', { ...ctx, cardCount: 12, questionCount: 40 }).map((q) => q.kind);
    expect(withCards).toEqual(['study_minutes', 'reviews', 'questions']);
  });

  it('suggests a study target near recent habit, not above the goal', () => {
    const q = suggestQuests('daily', { ...ctx, recentDailyMinutes: 40 })[0]!;
    expect(q.target).toBe(50);
    expect(suggestQuests('daily', { ...ctx, dailyGoalMinutes: 30, recentDailyMinutes: 200 })[0]!.target).toBe(30);
  });

  it('keeps edited targets inside the template range', () => {
    expect(clampTarget('reviews', 3)).toBe(10);
    expect(clampTarget('study_minutes', 33)).toBe(35);
    expect(clampTarget('study_days', 12)).toBe(7);
  });

  it('lowers the reward for a lowered target and never raises it', () => {
    expect(rewardFor('reviews', 30, 30)).toBe(10);
    expect(rewardFor('reviews', 60, 30)).toBe(10);
    expect(rewardFor('reviews', 15, 30)).toBe(5);
    expect(rewardFor('reviews', 10, 300)).toBe(2);
  });

  it('measures progress from activity', () => {
    const days = [day({ studyMinutes: 25.6, reviews: 4 }), day({ studyMinutes: 5, focusBlocks: 1 })];
    expect(questProgress('study_minutes', days)).toBe(30);
    expect(questProgress('study_days', days)).toBe(1);
    expect(questProgress('focus_blocks', days)).toBe(1);
  });
});

describe('achievements', () => {
  it('have unique ids and positive rewards', () => {
    const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
    expect(ids.size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) expect(a.reward).toBeGreaterThan(0);
  });
});
