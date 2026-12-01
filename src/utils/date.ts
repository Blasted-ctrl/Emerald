export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** Local midnight of the day containing `ts`. DST-safe (uses calendar fields). */
export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function endOfDay(ts: number): number {
  return addDays(startOfDay(ts), 1) - 1;
}

/** Calendar-day arithmetic (keeps wall-clock time across DST changes). */
export function addDays(ts: number, days: number): number {
  const d = new Date(ts);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

export function startOfWeek(ts: number, weekStartsOn: 0 | 1): number {
  const d = new Date(startOfDay(ts));
  const diff = (d.getDay() - weekStartsOn + 7) % 7;
  d.setDate(d.getDate() - diff);
  return d.getTime();
}

export function startOfMonth(ts: number): number {
  const d = new Date(startOfDay(ts));
  d.setDate(1);
  return d.getTime();
}

export function isSameDay(a: number, b: number): boolean {
  return startOfDay(a) === startOfDay(b);
}

/** Whole calendar days from `from` to `to` (negative if `to` is earlier). */
export function calendarDaysBetween(from: number, to: number): number {
  const a = new Date(startOfDay(from));
  const b = new Date(startOfDay(to));
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / DAY_MS);
}

/** Timestamp for `day` (any instant on that day) at `minutes` after midnight. */
export function atMinutes(day: number, minutes: number): number {
  const d = new Date(startOfDay(day));
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return d.getTime();
}

export function minutesOfDay(ts: number): number {
  const d = new Date(ts);
  return d.getHours() * 60 + d.getMinutes();
}

const weekdayLong = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const dayMonth = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const fullDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const monthYear = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export const format = {
  weekday: (ts: number) => weekdayLong.format(ts),
  weekdayShort: (ts: number) => weekdayShort.format(ts),
  dayMonth: (ts: number) => dayMonth.format(ts),
  fullDate: (ts: number) => fullDate.format(ts),
  monthYear: (ts: number) => monthYear.format(ts),
  time: (ts: number) => timeFmt.format(ts),
  /** "Mon 30 Nov" */
  shortDate: (ts: number) => `${weekdayShort.format(ts)} ${dayMonth.format(ts)}`,
  /** "Mon 30 Nov, 14:30" */
  dateTime: (ts: number) => `${weekdayShort.format(ts)} ${dayMonth.format(ts)}, ${timeFmt.format(ts)}`,
};

/** Weekday names for 0..6 (Sunday first), localised. */
export function weekdayNames(style: 'long' | 'short' = 'short'): string[] {
  // 2023-01-01 was a Sunday.
  const base = new Date(2023, 0, 1).getTime();
  const fmt = style === 'long' ? weekdayLong : weekdayShort;
  return Array.from({ length: 7 }, (_, i) => fmt.format(addDays(base, i)));
}

/** 570 -> "9:30" using the locale's time format. */
export function formatMinutes(minutes: number): string {
  return timeFmt.format(atMinutes(new Date(2023, 0, 2).getTime(), minutes));
}

/** 5400 -> "1h 30m", 600 -> "10m", 30 -> "30s". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  if (m > 0) return `${m}m`;
  return s === 0 ? '0m' : `${s}s`;
}

/** 1500 -> "25:00", 3725 -> "1:02:05". */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Human label for a deadline relative to `now`. */
export function describeDue(dueAt: number, now: number = Date.now()): string {
  const days = calendarDaysBetween(now, dueAt);
  if (days < -1) return `${-days} days overdue`;
  if (days === -1) return 'Due yesterday';
  if (days === 0) return dueAt < now ? 'Due earlier today' : `Due today, ${format.time(dueAt)}`;
  if (days === 1) return `Due tomorrow, ${format.time(dueAt)}`;
  if (days < 7) return `Due ${format.weekday(dueAt)}`;
  return `Due ${format.dayMonth(dueAt)}`;
}

/** "in 3 days", "tomorrow", "today", "2 days ago". */
export function describeDaysUntil(ts: number, now: number = Date.now()): string {
  const days = calendarDaysBetween(now, ts);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  if (days > 1) return `in ${days} days`;
  return `${-days} days ago`;
}

export function greetingFor(ts: number): string {
  const h = new Date(ts).getHours();
  if (h < 5) return 'Working late';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}
