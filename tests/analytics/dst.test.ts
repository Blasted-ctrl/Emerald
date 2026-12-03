import { distributeAcrossDays } from '@/database/repositories/studySessions';
import { buildBuckets, computeStreaks, daysIn, resolvePeriod, sumIntoBuckets } from '@/features/analytics/metrics';
import { addDays, startOfDay, startOfWeek } from '@/utils/date';

/**
 * Daylight-saving behaviour, checked in whatever local zone the tests run in.
 * The transition days are discovered rather than hard-coded; in a zone
 * without DST these tests are skipped.
 */
const HOUR = 3600_000;

function transitions(year: number): { spring: number | null; fall: number | null } {
  let spring: number | null = null;
  let fall: number | null = null;
  for (let day = new Date(year, 0, 1).getTime(); new Date(day).getFullYear() === year; day = addDays(day, 1)) {
    const length = addDays(day, 1) - day;
    if (length === 23 * HOUR && spring == null) spring = day;
    if (length === 25 * HOUR && fall == null) fall = day;
  }
  return { spring, fall };
}

const { spring, fall } = transitions(2026);
const springIt = spring != null ? it : it.skip;
const fallIt = fall != null ? it : it.skip;

describe('daylight saving in the local zone', () => {
  springIt('keeps the week containing the short day at seven midnight-aligned days', () => {
    const now = spring! + 12 * HOUR;
    for (const weekStartsOn of [0, 1] as const) {
      const w = resolvePeriod('week', now, { weekStartsOn });
      expect(w.range.from).toBe(startOfWeek(now, weekStartsOn));
      expect(w.days).toBe(7);
      const days = buildBuckets(w.range, 'day', weekStartsOn);
      expect(days).toHaveLength(7);
      expect(days.every((b) => new Date(b.start).getHours() === 0)).toBe(true);
      expect(days.some((b) => b.end - b.start === 23 * HOUR)).toBe(true);
      expect(sumIntoBuckets([1, 1, 1, 1, 1, 1, 1], w.range.from, buildBuckets(w.range, 'week', weekStartsOn))).toEqual([7]);
    }
  });

  springIt('splits a session over the short night by wall-clock overlap', () => {
    const start = spring! - HOUR; // 23:00 the evening before
    const end = addDays(spring!, 1) + HOUR; // 01:00 the morning after: a 23 + 2 hour span
    const parts = distributeAcrossDays({ startedAt: start, endedAt: end, durationSeconds: 25 * 3600 });
    expect(parts.map((p) => p.day)).toEqual([addDays(spring!, -1), spring!, addDays(spring!, 1)]);
    expect(parts.map((p) => Math.round(p.seconds))).toEqual([3600, 23 * 3600, 3600]);
  });

  fallIt('counts a streak across the long day', () => {
    const days = [addDays(fall!, -1) + 20 * HOUR, fall! + 23 * HOUR, addDays(fall!, 1) + HOUR];
    expect(computeStreaks(days, addDays(fall!, 1) + 12 * HOUR)).toMatchObject({ current: 3, longest: 3 });
  });

  fallIt('keeps the month containing the long day at its calendar length', () => {
    const m = resolvePeriod('month', fall! + 12 * HOUR, { weekStartsOn: 1 });
    const monthDays = new Date(new Date(fall!).getFullYear(), new Date(fall!).getMonth() + 1, 0).getDate();
    expect(m.days).toBe(monthDays);
    expect(daysIn(m.previous!)).toBe(m.elapsedDays);
    expect(startOfDay(m.range.to)).toBe(m.range.to);
  });
});
