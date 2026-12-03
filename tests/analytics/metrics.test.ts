import {
  activeDayCount,
  buildBuckets,
  bucketIndexOf,
  computeStreaks,
  describeDelta,
  formatSignedDuration,
  goalDays,
  heatLevel,
  heatmapColumns,
  heatmapStart,
  niceHoursMax,
  periodDelta,
  rankShares,
  recallRate,
  resolvePeriod,
  scoreSummary,
  splitTopics,
  sumFirst,
  sumIntoBuckets,
  weeklyGoalStatus,
  workloadWeeks,
} from '@/features/analytics/metrics';
import { addDays, startOfDay } from '@/utils/date';

const d = (y: number, m: number, day: number, h = 0, min = 0) => new Date(y, m - 1, day, h, min).getTime();
const H = 3600;

// Wednesday 2 December 2026, mid-afternoon.
const NOW = d(2026, 12, 2, 15, 30);

describe('resolvePeriod', () => {
  it('uses the calendar week with Monday starts and compares the same elapsed days of last week', () => {
    const w = resolvePeriod('week', NOW, { weekStartsOn: 1 });
    expect(w.range).toEqual({ from: d(2026, 11, 30), to: d(2026, 12, 7) });
    expect(w.elapsed).toEqual({ from: d(2026, 11, 30), to: d(2026, 12, 3) });
    expect(w.days).toBe(7);
    expect(w.elapsedDays).toBe(3);
    expect(w.previous).toEqual({ from: d(2026, 11, 23), to: d(2026, 11, 26) });
    expect(w.bucket).toBe('day');
    expect(w.previousLabel).toBe('last week');
  });

  it('uses the calendar week with Sunday starts', () => {
    const w = resolvePeriod('week', NOW, { weekStartsOn: 0 });
    expect(w.range).toEqual({ from: d(2026, 11, 29), to: d(2026, 12, 6) });
    expect(w.elapsedDays).toBe(4);
    expect(w.previous).toEqual({ from: d(2026, 11, 22), to: d(2026, 11, 26) });
  });

  it('treats a Sunday as the last day of a Monday week and the first of a Sunday week', () => {
    const sunday = d(2026, 12, 6, 9);
    expect(resolvePeriod('week', sunday, { weekStartsOn: 1 }).elapsedDays).toBe(7);
    expect(resolvePeriod('week', sunday, { weekStartsOn: 0 }).elapsedDays).toBe(1);
  });

  it('uses the calendar month and compares with the start of last month', () => {
    const m = resolvePeriod('month', NOW, { weekStartsOn: 1 });
    expect(m.range).toEqual({ from: d(2026, 12, 1), to: d(2027, 1, 1) });
    expect(m.days).toBe(31);
    expect(m.elapsedDays).toBe(2);
    expect(m.previous).toEqual({ from: d(2026, 11, 1), to: d(2026, 11, 3) });
  });

  it('clamps the comparison to a shorter previous month', () => {
    const m = resolvePeriod('month', d(2026, 3, 31, 20), { weekStartsOn: 1 });
    expect(m.elapsedDays).toBe(31);
    expect(m.previous).toEqual({ from: d(2026, 2, 1), to: d(2026, 3, 1) });
  });

  it('crosses the year boundary for January', () => {
    const m = resolvePeriod('month', d(2027, 1, 10), { weekStartsOn: 1 });
    expect(m.previous).toEqual({ from: d(2026, 12, 1), to: d(2026, 12, 11) });
  });

  it('falls back to a rolling 90 days for the term without a dated semester', () => {
    const t = resolvePeriod('term', NOW, { weekStartsOn: 1, semester: null });
    expect(t.range.to).toBe(d(2026, 12, 3));
    expect(t.range.from).toBe(addDays(d(2026, 12, 2), -89));
    expect(t.days).toBe(90);
    expect(t.elapsedDays).toBe(90);
    expect(t.previous).toEqual({ from: addDays(t.range.from, -90), to: t.range.from });
    expect(t.bucket).toBe('week');
    expect(t.label).toBe('Last 90 days');
  });

  it('uses a semester that contains today', () => {
    const semester = { name: 'Fall 2026', start: d(2026, 9, 1), end: d(2026, 12, 20) };
    const t = resolvePeriod('term', NOW, { weekStartsOn: 1, semester });
    expect(t.range).toEqual({ from: d(2026, 9, 1), to: d(2026, 12, 21) });
    expect(t.label).toBe('Fall 2026');
    // 30 days of September + 31 + 30 + 2.
    expect(t.elapsedDays).toBe(93);
    expect(t.previous).toEqual({ from: addDays(d(2026, 9, 1), -93), to: d(2026, 9, 1) });
  });

  it('ignores a semester that has already ended', () => {
    const semester = { name: 'Spring', start: d(2026, 2, 1), end: d(2026, 6, 1) };
    expect(resolvePeriod('term', NOW, { weekStartsOn: 1, semester }).label).toBe('Last 90 days');
  });

  it('spans all time from the first activity, with no comparison', () => {
    const a = resolvePeriod('all', NOW, { weekStartsOn: 1, firstActivity: d(2026, 10, 10, 14) });
    expect(a.range).toEqual({ from: d(2026, 10, 10), to: d(2026, 12, 3) });
    expect(a.previous).toBeNull();
    expect(a.bucket).toBe('week');
  });

  it('picks the all-time bucket size from the length of history', () => {
    expect(resolvePeriod('all', NOW, { weekStartsOn: 1, firstActivity: null })).toMatchObject({ days: 1, bucket: 'day' });
    expect(resolvePeriod('all', NOW, { weekStartsOn: 1, firstActivity: d(2026, 11, 20) }).bucket).toBe('day');
    expect(resolvePeriod('all', NOW, { weekStartsOn: 1, firstActivity: d(2025, 1, 1) }).bucket).toBe('month');
  });
});

describe('buckets', () => {
  it('splits a week into seven days', () => {
    const w = resolvePeriod('week', NOW, { weekStartsOn: 1 });
    const b = buildBuckets(w.range, 'day', 1);
    expect(b).toHaveLength(7);
    expect(b[0]).toEqual({ start: d(2026, 11, 30), end: d(2026, 12, 1), partial: false });
    expect(bucketIndexOf(b, NOW)).toBe(2);
  });

  it('clips calendar weeks to a rolling range, marking the edges partial', () => {
    const t = resolvePeriod('term', NOW, { weekStartsOn: 1 });
    const b = buildBuckets(t.range, 'week', 1);
    expect(b[0]!.start).toBe(t.range.from);
    expect(b[0]!.partial).toBe(true);
    expect(b[b.length - 1]!.end).toBe(t.range.to);
    expect(b[b.length - 1]!.partial).toBe(true);
    // Contiguous, non-overlapping.
    for (let i = 1; i < b.length; i++) expect(b[i]!.start).toBe(b[i - 1]!.end);
    expect(b.slice(1, -1).every((x) => !x.partial && new Date(x.start).getDay() === 1)).toBe(true);
  });

  it('aligns week buckets to Sunday when weeks start on Sunday', () => {
    const t = resolvePeriod('term', NOW, { weekStartsOn: 0 });
    const b = buildBuckets(t.range, 'week', 0);
    expect(b.slice(1).every((x) => new Date(x.start).getDay() === 0)).toBe(true);
  });

  it('uses calendar months', () => {
    const b = buildBuckets({ from: d(2026, 1, 15), to: d(2026, 4, 3) }, 'month', 1);
    expect(b.map((x) => [x.start, x.end, x.partial])).toEqual([
      [d(2026, 1, 15), d(2026, 2, 1), true],
      [d(2026, 2, 1), d(2026, 3, 1), false],
      [d(2026, 3, 1), d(2026, 4, 1), false],
      [d(2026, 4, 1), d(2026, 4, 3), true],
    ]);
  });

  it('returns nothing for an empty range', () => {
    expect(buildBuckets({ from: NOW, to: NOW }, 'day', 1)).toEqual([]);
  });

  it('sums daily values into buckets', () => {
    const from = d(2026, 11, 26); // Thursday
    const daily = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const b = buildBuckets({ from, to: addDays(from, 10) }, 'week', 1);
    // Thu-Sun | Mon-Sat (6 days, range ends Sunday 6 Dec at midnight)
    expect(b).toHaveLength(2);
    expect(sumIntoBuckets(daily, from, b)).toEqual([1 + 2 + 3 + 4, 5 + 6 + 7 + 8 + 9 + 10]);
    expect(sumFirst(daily, 3)).toBe(6);
    expect(sumFirst([], 3)).toBe(0);
  });
});

describe('deltas', () => {
  it('compares with the previous period', () => {
    expect(periodDelta(10 * H, 8 * H)).toEqual({ current: 10 * H, previous: 8 * H, diff: 2 * H, ratio: 0.25 });
    expect(periodDelta(H, 0)).toMatchObject({ diff: H, ratio: null });
    expect(periodDelta(0, 0)).toMatchObject({ diff: 0, ratio: null });
    expect(periodDelta(H, null)).toBeNull();
  });

  it('formats signed durations', () => {
    expect(formatSignedDuration(2 * H + 600)).toBe('+2h 10m');
    expect(formatSignedDuration(-45 * 60)).toBe('−45m');
    expect(formatSignedDuration(3 * H)).toBe('+3h');
    expect(formatSignedDuration(0)).toBe('±0m');
    expect(formatSignedDuration(20)).toBe('±0m');
    expect(describeDelta(2 * H + 600)).toBe('2 hours 10 minutes more');
    expect(describeDelta(-60)).toBe('1 minute less');
    expect(describeDelta(10)).toBe('about the same');
  });
});

describe('goals', () => {
  it('counts days that reached the daily goal among elapsed days', () => {
    expect(goalDays([2 * H, H, 0, 3 * H, 5 * H], 2 * H, 4)).toEqual({ met: 2, days: 4 });
    expect(goalDays([], 2 * H, 7)).toEqual({ met: 0, days: 0 });
    expect(goalDays([H], 0)).toBeNull();
  });

  it('judges only complete calendar weeks inside the range', () => {
    const t = resolvePeriod('term', NOW, { weekStartsOn: 1 });
    const daily = new Array(t.days).fill(H); // 7h per full week
    const met = weeklyGoalStatus(daily, t.range, NOW, 1, 6 * H)!;
    // Range starts Friday 4 Sep; full weeks are 7 Sep .. 30 Nov.
    expect(met.completeWeeks).toBe(12);
    expect(met.weeksMet).toBe(12);
    expect(met.thisWeek).toBe(3 * H); // Mon-Wed
    expect(weeklyGoalStatus(daily, t.range, NOW, 1, 8 * H)!.weeksMet).toBe(0);
    expect(weeklyGoalStatus(daily, t.range, NOW, 1, 0)).toBeNull();
  });

  it('reports the running week for the week period without judging it', () => {
    const w = resolvePeriod('week', NOW, { weekStartsOn: 1 });
    const status = weeklyGoalStatus([H, 2 * H, 30 * 60, 0, 0, 0, 0], w.range, NOW, 1, 10 * H)!;
    expect(status).toEqual({ goalSeconds: 10 * H, thisWeek: 3.5 * H, completeWeeks: 0, weeksMet: 0 });
  });

  it('counts a week as complete on the first day of the next week', () => {
    const monday = d(2026, 12, 7, 8);
    const range = { from: d(2026, 11, 30), to: d(2026, 12, 8) };
    const status = weeklyGoalStatus([H, H, H, H, H, H, H, 0], range, monday, 1, 7 * H)!;
    expect(status).toMatchObject({ completeWeeks: 1, weeksMet: 1, thisWeek: 0 });
  });
});

describe('streaks', () => {
  it('handles empty history', () => {
    expect(computeStreaks([], NOW)).toEqual({ current: 0, longest: 0, lastActive: null });
  });

  it('counts a run across a month boundary ending today', () => {
    const days = [d(2026, 11, 28), d(2026, 11, 29), d(2026, 11, 30), d(2026, 12, 1), d(2026, 12, 2)];
    expect(computeStreaks(days, NOW)).toEqual({ current: 5, longest: 5, lastActive: d(2026, 12, 2) });
  });

  it('keeps the streak current when today has no study yet', () => {
    const days = [d(2026, 11, 30), d(2026, 12, 1)];
    expect(computeStreaks(days, NOW).current).toBe(2);
  });

  it('breaks the current streak after a full day without study', () => {
    const days = [d(2026, 11, 29), d(2026, 11, 30)];
    expect(computeStreaks(days, NOW)).toMatchObject({ current: 0, longest: 2 });
  });

  it('finds the longest run separately from the current one', () => {
    const days = [d(2026, 10, 30), d(2026, 10, 31), d(2026, 11, 1), d(2026, 11, 2), d(2026, 11, 10), d(2026, 12, 1), d(2026, 12, 2)];
    expect(computeStreaks(days, NOW)).toMatchObject({ current: 2, longest: 4 });
  });

  it('runs across a year boundary and ignores duplicates and time of day', () => {
    const days = [d(2025, 12, 31, 22), d(2025, 12, 31, 8), d(2026, 1, 1, 0, 30), d(2026, 1, 2, 23, 59)];
    expect(computeStreaks(days, d(2026, 1, 2, 12))).toMatchObject({ current: 3, longest: 3, lastActive: d(2026, 1, 2) });
  });

  it('counts active days in the elapsed part of a range', () => {
    expect(activeDayCount([0, 10, 0, 5, 7], 4)).toBe(2);
    expect(activeDayCount([])).toBe(0);
  });
});

describe('heatmap', () => {
  it('steps intensity relative to the daily goal', () => {
    const goal = 2 * H;
    expect(heatLevel(0, goal)).toBe(0);
    expect(heatLevel(60, goal)).toBe(1);
    expect(heatLevel(0.25 * goal, goal)).toBe(2);
    expect(heatLevel(0.5 * goal, goal)).toBe(3);
    expect(heatLevel(goal, goal)).toBe(4);
    expect(heatLevel(5 * goal, goal)).toBe(4);
    // Without a goal: fixed steps.
    expect(heatLevel(20 * 60, 0)).toBe(1);
    expect(heatLevel(30 * 60, 0)).toBe(2);
    expect(heatLevel(H, 0)).toBe(3);
    expect(heatLevel(2 * H, 0)).toBe(4);
  });

  it('lays out 12 week columns ending with the current week', () => {
    const start = heatmapStart(NOW, 1);
    expect(start).toBe(addDays(d(2026, 11, 30), -77));
    const daily = new Array(84).fill(0);
    daily[0] = H;
    daily[77 + 2] = 3 * H; // today
    const cols = heatmapColumns(daily, NOW, 1, 2 * H);
    expect(cols).toHaveLength(12);
    expect(cols.every((c) => c.cells.length === 7)).toBe(true);
    expect(cols[0]!.cells[0]).toEqual({ day: start, seconds: H, level: 3, future: false });
    const last = cols[11]!;
    expect(last.weekStart).toBe(d(2026, 11, 30));
    expect(last.cells[2]).toMatchObject({ day: d(2026, 12, 2), level: 4, future: false });
    expect(last.cells[3]!.future).toBe(true);
    expect(last.cells.filter((c) => c.future)).toHaveLength(4);
  });

  it('starts columns on Sunday for Sunday weeks', () => {
    const cols = heatmapColumns([], NOW, 0, H);
    expect(cols.every((c) => new Date(c.weekStart).getDay() === 0)).toBe(true);
    expect(cols[11]!.weekStart).toBe(d(2026, 11, 29));
  });
});

describe('flashcards and practice', () => {
  it('computes recall only with reviews', () => {
    expect(recallRate(9, 10)).toBe(0.9);
    expect(recallRate(0, 0)).toBeNull();
  });

  it('averages per-attempt percentages and finds the best', () => {
    expect(scoreSummary([])).toEqual({ count: 0, average: null, best: null });
    const s = scoreSummary([
      { score: 5, maxScore: 10 },
      { score: 9, maxScore: 10 },
      { score: 1, maxScore: 1 },
      { score: 3, maxScore: 0 },
    ]);
    expect(s.count).toBe(3);
    expect(s.average).toBeCloseTo((0.5 + 0.9 + 1) / 3);
    expect(s.best).toBe(1);
  });

  it('splits topics into strong and weak without overlap', () => {
    const t = (topic: string, accuracy: number, answered = 5) => ({ topic, accuracy, answered });
    expect(splitTopics([t('A', 0.9)])).toEqual({ strong: [], weak: [] });
    expect(splitTopics([t('A', 0.9), t('B', 0.2)])).toEqual({ strong: [t('A', 0.9)], weak: [t('B', 0.2)] });
    const many = [t('A', 0.1), t('B', 0.95), t('C', 0.5), t('D', 0.8), t('E', 0.3), t('F', 0.6), t('G', 0.7)];
    const split = splitTopics(many);
    expect(split.strong.map((x) => x.topic)).toEqual(['B', 'D', 'G']);
    expect(split.weak.map((x) => x.topic)).toEqual(['A', 'E', 'C']);
  });
});

describe('shares and workload', () => {
  it('ranks by time and computes shares', () => {
    const r = rankShares([
      { id: 'a', seconds: H },
      { id: 'b', seconds: 3 * H },
      { id: 'c', seconds: 0 },
    ]);
    expect(r.map((x) => x.id)).toEqual(['b', 'a']);
    expect(r[0]!.share).toBeCloseTo(0.75);
    expect(r[1]!.share).toBeCloseTo(0.25);
    expect(rankShares([])).toEqual([]);
  });

  it('counts deadlines and exams per calendar week within their horizons', () => {
    const now = d(2026, 12, 2, 10);
    const weeks = workloadWeeks(
      [d(2026, 12, 2, 9), d(2026, 12, 3, 12), d(2026, 12, 8), d(2026, 12, 16, 9), d(2026, 12, 17)],
      [d(2026, 12, 20, 9), d(2027, 1, 1, 9), d(2027, 1, 2)],
      now,
      1,
    );
    expect(weeks.map((w) => w.weekStart)).toEqual([d(2026, 11, 30), d(2026, 12, 7), d(2026, 12, 14), d(2026, 12, 21), d(2026, 12, 28)]);
    expect(weeks.map((w) => w.assignments)).toEqual([1, 1, 1, null, null]);
    expect(weeks.map((w) => w.exams)).toEqual([0, 0, 1, 0, 1]);
  });

  it('starts workload weeks on Sunday when configured', () => {
    const weeks = workloadWeeks([], [], d(2026, 12, 2, 10), 0);
    expect(weeks[0]!.weekStart).toBe(d(2026, 11, 29));
    expect(weeks.every((w) => new Date(w.weekStart).getDay() === 0)).toBe(true);
  });
});

describe('axis', () => {
  it('rounds the axis to readable hour steps', () => {
    expect(niceHoursMax(0)).toEqual({ max: 0.5 * H, step: 0.5 * H });
    expect(niceHoursMax(1.7 * H)).toEqual({ max: 2 * H, step: 0.5 * H });
    expect(niceHoursMax(3.2 * H)).toEqual({ max: 4 * H, step: H });
    expect(niceHoursMax(13 * H)).toEqual({ max: 15 * H, step: 5 * H });
    const big = niceHoursMax(3000 * H);
    expect(big.max).toBeGreaterThanOrEqual(3000 * H);
    expect(big.max / big.step).toBeLessThanOrEqual(4);
  });

  it('startOfDay helper sanity for test dates', () => {
    expect(startOfDay(NOW)).toBe(d(2026, 12, 2));
  });
});
