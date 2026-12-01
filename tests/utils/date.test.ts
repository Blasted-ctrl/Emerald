import {
  addDays,
  calendarDaysBetween,
  describeDue,
  formatClock,
  formatDuration,
  startOfDay,
  startOfWeek,
} from '@/utils/date';
import { createId } from '@/utils/id';

describe('date utils', () => {
  const mon = new Date(2026, 10, 30, 15, 20).getTime(); // Monday 30 Nov 2026

  it('computes week starts for Monday and Sunday weeks', () => {
    expect(new Date(startOfWeek(mon, 1)).getDate()).toBe(30);
    expect(new Date(startOfWeek(mon, 0)).getDate()).toBe(29);
    const sun = new Date(2026, 10, 29, 9).getTime();
    expect(new Date(startOfWeek(sun, 1)).getDate()).toBe(23);
  });

  it('counts calendar days independent of time of day', () => {
    const lateTonight = new Date(2026, 10, 30, 23, 59).getTime();
    const earlyTomorrow = new Date(2026, 11, 1, 0, 1).getTime();
    expect(calendarDaysBetween(lateTonight, earlyTomorrow)).toBe(1);
    expect(calendarDaysBetween(earlyTomorrow, lateTonight)).toBe(-1);
    expect(calendarDaysBetween(mon, addDays(mon, 30))).toBe(30);
  });

  it('startOfDay is idempotent', () => {
    expect(startOfDay(startOfDay(mon))).toBe(startOfDay(mon));
  });

  it('describes deadlines relative to now', () => {
    expect(describeDue(addDays(mon, -3), mon)).toBe('3 days overdue');
    expect(describeDue(addDays(mon, -1), mon)).toBe('Due yesterday');
    expect(describeDue(addDays(mon, 1), mon)).toMatch(/^Due tomorrow/);
  });

  it('formats durations and clocks', () => {
    expect(formatDuration(5400)).toBe('1h 30m');
    expect(formatDuration(3600)).toBe('1h');
    expect(formatDuration(600)).toBe('10m');
    expect(formatDuration(42)).toBe('42s');
    expect(formatClock(1500)).toBe('25:00');
    expect(formatClock(3725)).toBe('1:02:05');
    expect(formatClock(-5)).toBe('0:00');
  });
});

describe('createId', () => {
  it('is unique and roughly time-ordered', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => createId()));
    expect(ids.size).toBe(2000);
    expect(createId(1000) < createId(2000)).toBe(true);
  });
});
