import { addDays, calendarDaysBetween, startOfDay } from '@/utils/date';

/**
 * Repeat rules for calendar events, stored as JSON in `calendar_events.recurrence`.
 * Occurrences keep the first event's local wall-clock time across DST changes.
 */
export type Recurrence = {
  freq: 'daily' | 'weekly' | 'monthly';
  /** Every N days / weeks / months (≥ 1). */
  interval: number;
  /** Weekly only: weekdays 0 (Sunday) … 6. Defaults to the first event's weekday. */
  weekdays?: number[];
  /** Last day an occurrence may start on (any instant on that day), or null. */
  until?: number | null;
  /** Total number of occurrences, or null. */
  count?: number | null;
};

/** Upper bound on generated occurrences, so a bad rule can never hang the app. */
const MAX_STEPS = 5000;

export function parseRecurrence(json: string | null | undefined): Recurrence | null {
  if (!json) return null;
  try {
    const r = JSON.parse(json) as Partial<Recurrence>;
    if (r.freq !== 'daily' && r.freq !== 'weekly' && r.freq !== 'monthly') return null;
    const interval = Number.isInteger(r.interval) && r.interval! >= 1 ? r.interval! : 1;
    const weekdays = Array.isArray(r.weekdays) ? [...new Set(r.weekdays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : undefined;
    return {
      freq: r.freq,
      interval,
      weekdays: weekdays?.length ? weekdays : undefined,
      until: typeof r.until === 'number' ? r.until : null,
      count: Number.isInteger(r.count) && r.count! > 0 ? r.count! : null,
    };
  } catch {
    return null;
  }
}

/** Same wall-clock time as `start`, `months` months later; null when that day does not exist (e.g. 31 Feb). */
function addMonthsExact(start: number, months: number): number | null {
  const s = new Date(start);
  const d = new Date(start);
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  if (s.getDate() > lastDay) return null;
  d.setDate(s.getDate());
  return d.getTime();
}

/** Every occurrence start of the series, in order, lazily. */
function* allStarts(startsAt: number, rule: Recurrence): Generator<number> {
  const untilEnd = rule.until != null ? addDays(startOfDay(rule.until), 1) : Infinity;
  let produced = 0;
  const emit = (t: number) => t < untilEnd && (rule.count == null || produced < rule.count);

  if (rule.freq === 'daily') {
    for (let k = 0; k < MAX_STEPS; k++) {
      const t = addDays(startsAt, k * rule.interval);
      if (!emit(t)) return;
      produced++;
      yield t;
    }
    return;
  }

  if (rule.freq === 'monthly') {
    for (let k = 0; k < MAX_STEPS; k++) {
      const t = addMonthsExact(startsAt, k * rule.interval);
      if (t == null) continue;
      if (!emit(t)) return;
      produced++;
      yield t;
    }
    return;
  }

  // Weekly: walk week by week from the Sunday of the first event's week.
  const weekdays = rule.weekdays?.length ? rule.weekdays : [new Date(startsAt).getDay()];
  const firstWeekday = new Date(startsAt).getDay();
  const weekAnchor = addDays(startsAt, -firstWeekday); // same time of day, on Sunday
  for (let w = 0; w < MAX_STEPS; w++) {
    const weekStart = addDays(weekAnchor, w * 7 * rule.interval);
    for (const wd of weekdays) {
      const t = addDays(weekStart, wd);
      if (t < startsAt) continue;
      if (!emit(t)) return;
      produced++;
      yield t;
    }
  }
}

/**
 * Starts of the occurrences that overlap [from, to). A one-off event
 * (`rule` null) has the single occurrence `startsAt`. `exdates` are
 * occurrence starts that were deleted individually.
 */
export function occurrencesBetween(
  startsAt: number,
  durationMs: number,
  rule: Recurrence | null,
  from: number,
  to: number,
  exdates: readonly number[] = [],
): number[] {
  const dur = Math.max(0, durationMs);
  const excluded = new Set(exdates);
  const overlaps = (t: number) => t < to && t + Math.max(dur, 1) > from;
  if (!rule) return overlaps(startsAt) && !excluded.has(startsAt) ? [startsAt] : [];
  const out: number[] = [];
  for (const t of allStarts(startsAt, rule)) {
    if (t >= to) break;
    if (overlaps(t) && !excluded.has(t)) out.push(t);
  }
  return out;
}

/** The first occurrence starting at or after `after`, or null. */
export function nextOccurrence(startsAt: number, rule: Recurrence | null, after: number, exdates: readonly number[] = []): number | null {
  const excluded = new Set(exdates);
  if (!rule) return startsAt >= after && !excluded.has(startsAt) ? startsAt : null;
  for (const t of allStarts(startsAt, rule)) {
    if (t >= after && !excluded.has(t)) return t;
  }
  return null;
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Every 2 weeks on Mon, Wed until 12 Dec", for lists and the form. */
export function describeRecurrence(rule: Recurrence | null, startsAt: number, formatDate: (ts: number) => string): string {
  if (!rule) return 'Does not repeat';
  const unit = rule.freq === 'daily' ? 'day' : rule.freq === 'weekly' ? 'week' : 'month';
  let text = rule.interval === 1 ? `Every ${unit}` : `Every ${rule.interval} ${unit}s`;
  if (rule.freq === 'daily' && rule.interval === 1) text = 'Daily';
  if (rule.freq === 'weekly') {
    const days = rule.weekdays?.length ? rule.weekdays : [new Date(startsAt).getDay()];
    text += ` on ${days.map((d) => WEEKDAY_NAMES[d]).join(', ')}`;
  }
  if (rule.freq === 'monthly') text += ` on day ${new Date(startsAt).getDate()}`;
  if (rule.count) text += `, ${rule.count} times`;
  else if (rule.until != null) text += ` until ${formatDate(rule.until)}`;
  return text;
}

/** Days the event spans (≥ 1), for multi-day and all-day events. */
export function spanDays(startsAt: number, endsAt: number | null): number {
  if (endsAt == null || endsAt <= startsAt) return 1;
  return calendarDaysBetween(startsAt, endsAt - 1) + 1;
}
