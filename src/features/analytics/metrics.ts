import { addDays, calendarDaysBetween, DAY_MS, startOfDay, startOfMonth, startOfWeek } from '@/utils/date';

/**
 * Pure date-range, bucketing, streak and delta maths for the Analytics
 * screen. Everything here takes plain numbers and returns plain numbers, so
 * it is unit tested without a database or a device.
 *
 * Conventions
 * - A range is half-open [from, to) and both ends are local midnights.
 * - "Day" values are the local-midnight timestamp of that day.
 * - Calendar arithmetic goes through `addDays` / `calendarDaysBetween`, which
 *   keep working across daylight-saving changes (days of 23 or 25 hours).
 */

export type Period = 'week' | 'month' | 'term' | 'all';
export type Bucket = 'day' | 'week' | 'month';
export type DateRange = { from: number; to: number };

export type SemesterSpan = { name: string; start: number; end: number };

export type PeriodWindow = {
  period: Period;
  /** The whole period, which may extend past today (e.g. the rest of the week). */
  range: DateRange;
  /** The part of the period up to and including today. */
  elapsed: DateRange;
  /**
   * The equally long stretch right before the period, matched to the elapsed
   * part (Wednesday this week is compared with Monday-Wednesday last week).
   * Null for "All time".
   */
  previous: DateRange | null;
  bucket: Bucket;
  /** Calendar days in `range`. */
  days: number;
  /** Calendar days in `elapsed`. */
  elapsedDays: number;
  /** Heading for the period, e.g. "This week", "Last 90 days". */
  label: string;
  /** Used in "+2h vs last week". */
  previousLabel: string;
};

/** Days between two local midnights (DST-safe). */
export function daysIn(range: DateRange): number {
  return Math.max(0, calendarDaysBetween(range.from, range.to));
}

/** Rolling window length for the "Term" period when no semester has dates. */
export const ROLLING_TERM_DAYS = 90;

/**
 * Resolves a period selection into concrete ranges.
 *
 * - Week: the calendar week containing `now`, starting on `weekStartsOn`.
 * - Month: the calendar month containing `now`.
 * - Term: the semester that contains today when it has start and end dates,
 *   otherwise the last 90 days including today.
 * - All: from the first recorded activity to today.
 */
export function resolvePeriod(
  period: Period,
  now: number,
  opts: { weekStartsOn: 0 | 1; semester?: SemesterSpan | null; firstActivity?: number | null },
): PeriodWindow {
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);

  let range: DateRange;
  let previousFrom: number | null = null;
  let label: string;
  let previousLabel: string;
  let bucket: Bucket = 'day';

  switch (period) {
    case 'week': {
      const from = startOfWeek(now, opts.weekStartsOn);
      range = { from, to: addDays(from, 7) };
      previousFrom = addDays(from, -7);
      label = 'This week';
      previousLabel = 'last week';
      break;
    }
    case 'month': {
      const from = startOfMonth(now);
      const next = new Date(from);
      next.setMonth(next.getMonth() + 1);
      range = { from, to: next.getTime() };
      previousFrom = startOfMonth(addDays(from, -1));
      label = 'This month';
      previousLabel = 'last month';
      break;
    }
    case 'term': {
      const sem = opts.semester;
      if (sem && startOfDay(sem.start) <= today && startOfDay(sem.end) >= today) {
        const from = startOfDay(sem.start);
        range = { from, to: addDays(startOfDay(sem.end), 1) };
        label = sem.name;
        previousLabel = 'the same span before';
      } else {
        range = { from: addDays(today, -(ROLLING_TERM_DAYS - 1)), to: tomorrow };
        label = `Last ${ROLLING_TERM_DAYS} days`;
        previousLabel = `the ${ROLLING_TERM_DAYS} days before`;
      }
      bucket = 'week';
      break;
    }
    case 'all': {
      const first = opts.firstActivity != null ? Math.min(startOfDay(opts.firstActivity), today) : today;
      range = { from: first, to: tomorrow };
      label = 'All time';
      previousLabel = '';
      const d = daysIn(range);
      bucket = d <= 31 ? 'day' : d <= 26 * 7 ? 'week' : 'month';
      break;
    }
  }

  const elapsed: DateRange = { from: range.from, to: Math.min(range.to, tomorrow) };
  const elapsedDays = daysIn(elapsed);

  let previous: DateRange | null = null;
  if (period === 'week' || period === 'month') {
    // Same number of elapsed days at the start of the previous week/month,
    // clamped to that period's length (31 March vs a 28-day February).
    const prevLength = calendarDaysBetween(previousFrom!, range.from);
    previous = { from: previousFrom!, to: addDays(previousFrom!, Math.min(elapsedDays, prevLength)) };
  } else if (period === 'term') {
    previous = { from: addDays(range.from, -elapsedDays), to: range.from };
  }

  return {
    period,
    range,
    elapsed,
    previous,
    bucket,
    days: daysIn(range),
    elapsedDays,
    label,
    previousLabel,
  };
}

export type BucketSpan = {
  start: number;
  end: number;
  /** True when the bucket is cut by the range edge (e.g. a half week). */
  partial: boolean;
};

/** Splits a range into day, calendar-week or calendar-month buckets, clipped to the range. */
export function buildBuckets(range: DateRange, bucket: Bucket, weekStartsOn: 0 | 1): BucketSpan[] {
  const out: BucketSpan[] = [];
  if (range.to <= range.from) return out;
  let cursor = range.from;
  while (cursor < range.to) {
    let naturalStart: number;
    let naturalEnd: number;
    if (bucket === 'day') {
      naturalStart = cursor;
      naturalEnd = addDays(cursor, 1);
    } else if (bucket === 'week') {
      naturalStart = startOfWeek(cursor, weekStartsOn);
      naturalEnd = addDays(naturalStart, 7);
    } else {
      naturalStart = startOfMonth(cursor);
      const next = new Date(naturalStart);
      next.setMonth(next.getMonth() + 1);
      naturalEnd = next.getTime();
    }
    const start = Math.max(naturalStart, range.from);
    const end = Math.min(naturalEnd, range.to);
    out.push({ start, end, partial: start !== naturalStart || end !== naturalEnd });
    cursor = end;
  }
  return out;
}

/**
 * Sums per-day values (index 0 = `from`) into buckets. Days outside the
 * daily array count as zero.
 */
export function sumIntoBuckets(daily: readonly number[], from: number, buckets: readonly BucketSpan[]): number[] {
  return buckets.map((b) => {
    const first = calendarDaysBetween(from, b.start);
    const last = calendarDaysBetween(from, b.end);
    let sum = 0;
    for (let i = Math.max(0, first); i < Math.min(daily.length, last); i++) sum += daily[i] ?? 0;
    return sum;
  });
}

/** Sum of the first `count` entries. */
export function sumFirst(values: readonly number[], count: number = values.length): number {
  let sum = 0;
  for (let i = 0; i < Math.min(count, values.length); i++) sum += values[i] ?? 0;
  return sum;
}

export type Delta = {
  current: number;
  previous: number;
  diff: number;
  /** Relative change; null when the previous value was zero. */
  ratio: number | null;
};

export function periodDelta(current: number, previous: number | null): Delta | null {
  if (previous == null) return null;
  return { current, previous, diff: current - previous, ratio: previous > 0 ? (current - previous) / previous : null };
}

const MINUS = '−';

/** 7800 -> "+2h 10m", -2700 -> "−45m", 0 -> "±0m". Rounded to whole minutes. */
export function formatSignedDuration(diffSeconds: number): string {
  const minutes = Math.round(Math.abs(diffSeconds) / 60);
  if (minutes === 0) return '±0m';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const body = h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
  return `${diffSeconds > 0 ? '+' : MINUS}${body}`;
}

/** Plain-language version for screen readers: "2 hours 10 minutes more". */
export function describeDelta(diffSeconds: number): string {
  const minutes = Math.round(Math.abs(diffSeconds) / 60);
  if (minutes === 0) return 'about the same';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const parts = [h ? `${h} hour${h === 1 ? '' : 's'}` : '', m ? `${m} minute${m === 1 ? '' : 's'}` : ''].filter(Boolean);
  return `${parts.join(' ')} ${diffSeconds > 0 ? 'more' : 'less'}`;
}

/** Days (of the first `count`) where the daily goal was reached. Null without a goal. */
export function goalDays(
  daily: readonly number[],
  goalSeconds: number,
  count: number = daily.length,
): { met: number; days: number } | null {
  if (goalSeconds <= 0) return null;
  const days = Math.min(count, daily.length);
  let met = 0;
  for (let i = 0; i < days; i++) if ((daily[i] ?? 0) >= goalSeconds) met++;
  return { met, days };
}

export type WeeklyGoalStatus = {
  goalSeconds: number;
  /** Seconds so far in the calendar week containing today (null if today is outside the range). */
  thisWeek: number | null;
  /** Calendar weeks that lie fully inside the range and have fully passed. */
  completeWeeks: number;
  /** Of those, weeks that reached the weekly goal. */
  weeksMet: number;
};

/**
 * Weekly goal progress. Only complete calendar weeks are judged, so a half
 * week at the start of a rolling range or the current week never counts as
 * "missed".
 */
export function weeklyGoalStatus(
  daily: readonly number[],
  range: DateRange,
  now: number,
  weekStartsOn: 0 | 1,
  goalSeconds: number,
): WeeklyGoalStatus | null {
  if (goalSeconds <= 0) return null;
  const today = startOfDay(now);
  let completeWeeks = 0;
  let weeksMet = 0;
  let thisWeek: number | null = null;
  for (const b of buildBuckets(range, 'week', weekStartsOn)) {
    const seconds = sumIntoBuckets(daily, range.from, [b])[0] ?? 0;
    if (today >= b.start && today < b.end) thisWeek = seconds;
    if (!b.partial && b.end <= today) {
      // A whole week inside the range that ended before today started.
      completeWeeks++;
      if (seconds >= goalSeconds) weeksMet++;
    }
  }
  return { goalSeconds, thisWeek, completeWeeks, weeksMet };
}

/** Local-midnight timestamp -> integer day number (DST-proof key). */
export function dayNumber(ts: number): number {
  const d = new Date(ts);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}

export type Streaks = {
  /**
   * Consecutive study days ending today. A streak that ended yesterday still
   * counts as current until today is over (today may simply not be studied yet).
   */
  current: number;
  longest: number;
  /** Most recent study day, or null. */
  lastActive: number | null;
};

/** Current and longest runs of consecutive days with any study. */
export function computeStreaks(activeDays: readonly number[], now: number): Streaks {
  const numbers = Array.from(new Set(activeDays.map(dayNumber))).sort((a, b) => a - b);
  if (!numbers.length) return { current: 0, longest: 0, lastActive: null };
  let longest = 1;
  let run = 1;
  for (let i = 1; i < numbers.length; i++) {
    run = numbers[i] === numbers[i - 1]! + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  const todayN = dayNumber(startOfDay(now));
  const set = new Set(numbers);
  let anchor: number | null = set.has(todayN) ? todayN : set.has(todayN - 1) ? todayN - 1 : null;
  let current = 0;
  while (anchor != null && set.has(anchor)) {
    current++;
    anchor--;
  }
  const lastActive = activeDays.reduce((max, d) => Math.max(max, startOfDay(d)), -Infinity);
  return { current, longest, lastActive };
}

/** Days in [range) with any study, from per-day seconds (index 0 = range.from). */
export function activeDayCount(daily: readonly number[], count: number = daily.length): number {
  let n = 0;
  for (let i = 0; i < Math.min(count, daily.length); i++) if ((daily[i] ?? 0) > 0) n++;
  return n;
}

export type HeatLevel = 0 | 1 | 2 | 3 | 4;

/**
 * Intensity step for one day, relative to the daily goal: none, under a
 * quarter, under half, under the goal, goal reached. Without a goal it falls
 * back to fixed steps of 30m / 1h / 2h.
 */
export function heatLevel(seconds: number, goalSeconds: number): HeatLevel {
  if (seconds <= 0) return 0;
  if (goalSeconds > 0) {
    const r = seconds / goalSeconds;
    return r >= 1 ? 4 : r >= 0.5 ? 3 : r >= 0.25 ? 2 : 1;
  }
  return seconds >= 7200 ? 4 : seconds >= 3600 ? 3 : seconds >= 1800 ? 2 : 1;
}

export type HeatCell = { day: number; seconds: number; level: HeatLevel; future: boolean };
export type HeatColumn = { weekStart: number; cells: HeatCell[] };

export const HEATMAP_WEEKS = 12;

/** First day of the heatmap grid: the week start `weeks - 1` weeks before this week. */
export function heatmapStart(now: number, weekStartsOn: 0 | 1, weeks: number = HEATMAP_WEEKS): number {
  return addDays(startOfWeek(now, weekStartsOn), -7 * (weeks - 1));
}

/**
 * Week columns of seven day cells, oldest first; the last column is the
 * current week. `daily[0]` is `heatmapStart(...)`.
 */
export function heatmapColumns(
  daily: readonly number[],
  now: number,
  weekStartsOn: 0 | 1,
  goalSeconds: number,
  weeks: number = HEATMAP_WEEKS,
): HeatColumn[] {
  const start = heatmapStart(now, weekStartsOn, weeks);
  const today = startOfDay(now);
  const cols: HeatColumn[] = [];
  for (let w = 0; w < weeks; w++) {
    const weekStart = addDays(start, w * 7);
    const cells: HeatCell[] = [];
    for (let d = 0; d < 7; d++) {
      const i = w * 7 + d;
      const day = addDays(weekStart, d);
      const seconds = daily[i] ?? 0;
      cells.push({ day, seconds, level: heatLevel(seconds, goalSeconds), future: day > today });
    }
    cols.push({ weekStart, cells });
  }
  return cols;
}

/** Share of reviews that were not "Again". Null without reviews. */
export function recallRate(passed: number, total: number): number | null {
  return total > 0 ? passed / total : null;
}

export type ScoredAttempt = { score: number; maxScore: number };

/** Average (mean of per-attempt percentages) and best score, as 0..1 ratios. */
export function scoreSummary(attempts: readonly ScoredAttempt[]): { count: number; average: number | null; best: number | null } {
  const ratios = attempts.filter((a) => a.maxScore > 0).map((a) => Math.min(1, Math.max(0, a.score / a.maxScore)));
  if (!ratios.length) return { count: 0, average: null, best: null };
  return {
    count: ratios.length,
    average: ratios.reduce((a, b) => a + b, 0) / ratios.length,
    best: Math.max(...ratios),
  };
}

/** Minimum graded answers before a topic is called strong or weak. */
export const MIN_TOPIC_ANSWERS = 3;

/**
 * Picks the strongest and weakest topics without listing a topic twice.
 * With n eligible topics each list gets at most floor(n / 2), capped at `limit`.
 */
export function splitTopics<T extends { accuracy: number; answered: number; topic: string }>(
  topics: readonly T[],
  limit = 3,
): { strong: T[]; weak: T[] } {
  const sorted = [...topics].sort(
    (a, b) => b.accuracy - a.accuracy || b.answered - a.answered || a.topic.localeCompare(b.topic),
  );
  const k = Math.min(limit, Math.floor(sorted.length / 2));
  if (k === 0) return { strong: [], weak: [] };
  return { strong: sorted.slice(0, k), weak: sorted.slice(-k).reverse() };
}

export type Share<T> = T & { seconds: number; share: number };

/** Ranks items by seconds (descending) and adds each one's share of the total. */
export function rankShares<T extends { seconds: number }>(items: readonly T[]): Share<T>[] {
  const total = items.reduce((a, b) => a + Math.max(0, b.seconds), 0);
  return items
    .filter((i) => i.seconds > 0)
    .map((i) => ({ ...i, share: total > 0 ? i.seconds / total : 0 }))
    .sort((a, b) => b.seconds - a.seconds);
}

export type WorkloadWeek = {
  weekStart: number;
  /** Open assignments due this week within the assignment horizon; null when the week starts after it. */
  assignments: number | null;
  exams: number;
};

export const ASSIGNMENT_HORIZON_DAYS = 14;
export const EXAM_HORIZON_DAYS = 30;

/**
 * Counts deadlines and exams per calendar week, from the current week to the
 * week containing the exam horizon. Items before `now` or past their horizon
 * are ignored.
 */
export function workloadWeeks(
  assignmentDue: readonly number[],
  examStarts: readonly number[],
  now: number,
  weekStartsOn: 0 | 1,
  assignmentDays = ASSIGNMENT_HORIZON_DAYS,
  examDays = EXAM_HORIZON_DAYS,
): WorkloadWeek[] {
  const assignmentEnd = now + assignmentDays * DAY_MS;
  const examEnd = now + examDays * DAY_MS;
  const first = startOfWeek(now, weekStartsOn);
  const lastWeek = startOfWeek(examEnd, weekStartsOn);
  const weeks: WorkloadWeek[] = [];
  for (let w = first; w <= lastWeek; w = addDays(w, 7)) {
    weeks.push({ weekStart: w, assignments: w < assignmentEnd ? 0 : null, exams: 0 });
  }
  const indexOf = (ts: number) => weeks.findIndex((w) => ts >= w.weekStart && ts < addDays(w.weekStart, 7));
  for (const ts of assignmentDue) {
    if (ts < now || ts >= assignmentEnd) continue;
    const week = weeks[indexOf(ts)];
    if (week && week.assignments != null) week.assignments++;
  }
  for (const ts of examStarts) {
    if (ts < now || ts >= examEnd) continue;
    const week = weeks[indexOf(ts)];
    if (week) week.exams++;
  }
  return weeks;
}

/** Index of the bucket containing `ts`, or -1. */
export function bucketIndexOf(buckets: readonly BucketSpan[], ts: number): number {
  return buckets.findIndex((b) => ts >= b.start && ts < b.end);
}

/** "Rounds up" an axis maximum (in seconds) to a readable hour step. */
export function niceHoursMax(maxSeconds: number): { max: number; step: number } {
  const hours = Math.max(maxSeconds / 3600, 0.5);
  const steps = [0.5, 1, 2, 5, 10, 25, 50, 100, 250, 500];
  for (const step of steps) {
    if (hours <= step * 4) {
      const n = Math.max(1, Math.ceil(hours / step));
      return { max: n * step * 3600, step: step * 3600 };
    }
  }
  const step = Math.ceil(hours / 4 / 100) * 100;
  return { max: Math.ceil(hours / step) * step * 3600, step: step * 3600 };
}
