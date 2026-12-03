import { addDays, atMinutes, calendarDaysBetween, startOfDay } from '@/utils/date';

/**
 * Finds study slots for an exam plan without any AI: sessions are spread
 * evenly over the allowed days before the exam, each placed in the first
 * gap of the preferred time window that does not touch anything already in
 * the calendar. The AI only decides what each session covers, so a plan can
 * never double-book the student.
 */

export type Interval = { start: number; end: number };

export type SlotOptions = {
  /** Earliest moment a session may start (usually now). */
  from: number;
  /** The exam start; no session ends after the day before it. */
  examAt: number;
  /** Weekdays (0 = Sunday … 6) the student can study. */
  days: number[];
  /** Preferred window, minutes after midnight. */
  windowStart: number;
  windowEnd: number;
  sessionMinutes: number;
  /** How many sessions to place. */
  sessions: number;
  /** Things already scheduled. */
  busy: Interval[];
  /** Minutes kept free around existing items. */
  buffer?: number;
};

export type Slot = Interval;

/** First gap of `minutes` inside [windowStart, windowEnd] on `day`, avoiding busy intervals. */
export function firstFreeSlot(day: number, o: Pick<SlotOptions, 'windowStart' | 'windowEnd' | 'sessionMinutes' | 'busy' | 'buffer' | 'from'>): Slot | null {
  const buffer = (o.buffer ?? 15) * 60_000;
  const len = o.sessionMinutes * 60_000;
  const windowStart = Math.max(atMinutes(day, o.windowStart), o.from);
  const windowEnd = atMinutes(day, o.windowEnd);
  // Round the start up to a quarter hour.
  let t = Math.ceil(windowStart / (15 * 60_000)) * 15 * 60_000;
  const busy = o.busy
    .filter((b) => b.end + buffer > t && b.start - buffer < windowEnd)
    .sort((a, b) => a.start - b.start);
  for (const b of busy) {
    if (t + len <= b.start - buffer) break;
    if (b.end + buffer > t) t = Math.ceil((b.end + buffer) / (15 * 60_000)) * 15 * 60_000;
  }
  return t + len <= windowEnd ? { start: t, end: t + len } : null;
}

export function planSlots(o: SlotOptions): Slot[] {
  const firstDay = startOfDay(o.from);
  const lastDay = addDays(startOfDay(o.examAt), -1);
  const total = calendarDaysBetween(firstDay, lastDay) + 1;
  if (total <= 0 || o.sessions <= 0 || !o.days.length) return [];
  const candidates: number[] = [];
  for (let i = 0; i < total; i++) {
    const day = addDays(firstDay, i);
    if (o.days.includes(new Date(day).getDay())) candidates.push(day);
  }
  // Days that actually have a free gap, in order.
  const free = candidates.map((day) => ({ day, slot: firstFreeSlot(day, o) })).filter((d): d is { day: number; slot: Slot } => d.slot != null);
  if (!free.length) return [];
  if (o.sessions >= free.length) return free.map((d) => d.slot);
  // Spread evenly, always including the last available day (final review).
  const picked: Slot[] = [];
  const step = (free.length - 1) / Math.max(1, o.sessions - 1);
  const used = new Set<number>();
  for (let k = 0; k < o.sessions; k++) {
    let idx = o.sessions === 1 ? free.length - 1 : Math.round(k * step);
    while (used.has(idx) && idx < free.length - 1) idx++;
    used.add(idx);
    picked.push(free[idx]!.slot);
  }
  return picked.sort((a, b) => a.start - b.start);
}

/** Sessions needed to reach `hoursPerWeek` until the exam (at least 1). */
export function sessionsFor(from: number, examAt: number, hoursPerWeek: number, sessionMinutes: number): number {
  const days = Math.max(1, calendarDaysBetween(from, examAt));
  return Math.max(1, Math.round(((days / 7) * hoursPerWeek * 60) / sessionMinutes));
}
