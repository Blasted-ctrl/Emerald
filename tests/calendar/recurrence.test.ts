/**
 * @jest-environment node
 */
import { eventsRepo } from '@/database/repositories/events';
import { HOUR, layoutTimed } from '@/features/calendar/layout';
import { describeRecurrence, nextOccurrence, occurrencesBetween, parseRecurrence } from '@/features/calendar/recurrence';

import { createTestDb } from '../helpers/nodeDb';

const at = (y: number, m: number, d: number, h = 9, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const day = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};

describe('recurrence', () => {
  it('returns a one-off event only when it overlaps the range', () => {
    const s = at(2026, 12, 3);
    expect(occurrencesBetween(s, 3_600_000, null, at(2026, 12, 3, 0), at(2026, 12, 4, 0))).toEqual([s]);
    expect(occurrencesBetween(s, 3_600_000, null, at(2026, 12, 4, 0), at(2026, 12, 5, 0))).toEqual([]);
    // An event that started before the range but is still running overlaps it.
    expect(occurrencesBetween(s, 3 * 3_600_000, null, at(2026, 12, 3, 10), at(2026, 12, 3, 23))).toEqual([s]);
  });

  it('repeats daily with an interval and an end date', () => {
    const rule = { freq: 'daily' as const, interval: 2, until: at(2026, 12, 9) };
    const got = occurrencesBetween(at(2026, 12, 1), 0, rule, at(2026, 11, 1), at(2027, 1, 1)).map(day);
    expect(got).toEqual(['2026-12-1 9:00', '2026-12-3 9:00', '2026-12-5 9:00', '2026-12-7 9:00', '2026-12-9 9:00']);
  });

  it('repeats weekly on chosen weekdays, skipping days before the first event', () => {
    // 2 Dec 2026 is a Wednesday; repeat Mon/Wed/Fri.
    const rule = { freq: 'weekly' as const, interval: 1, weekdays: [1, 3, 5] };
    const got = occurrencesBetween(at(2026, 12, 2, 14, 30), 0, rule, at(2026, 11, 30, 0), at(2026, 12, 12, 0)).map(day);
    expect(got).toEqual(['2026-12-2 14:30', '2026-12-4 14:30', '2026-12-7 14:30', '2026-12-9 14:30', '2026-12-11 14:30']);
  });

  it('repeats every other week and stops after a count', () => {
    const rule = { freq: 'weekly' as const, interval: 2, count: 3 };
    const got = occurrencesBetween(at(2026, 12, 2), 0, rule, 0, at(2027, 6, 1)).map(day);
    expect(got).toEqual(['2026-12-2 9:00', '2026-12-16 9:00', '2026-12-30 9:00']);
  });

  it('repeats monthly and skips months without that day', () => {
    const rule = { freq: 'monthly' as const, interval: 1, count: 4 };
    const got = occurrencesBetween(at(2027, 1, 31), 0, rule, 0, at(2028, 1, 1)).map(day);
    expect(got).toEqual(['2027-1-31 9:00', '2027-3-31 9:00', '2027-5-31 9:00', '2027-7-31 9:00']);
  });

  it('honours deleted occurrences', () => {
    const rule = { freq: 'daily' as const, interval: 1 };
    const s = at(2026, 12, 1);
    expect(occurrencesBetween(s, 0, rule, s, at(2026, 12, 4, 0), [at(2026, 12, 2)]).map(day)).toEqual(['2026-12-1 9:00', '2026-12-3 9:00']);
    expect(nextOccurrence(s, rule, at(2026, 12, 1, 12), [at(2026, 12, 2)])).toBe(at(2026, 12, 3));
  });

  it('keeps the wall-clock time across a daylight-saving change', () => {
    const rule = { freq: 'weekly' as const, interval: 1 };
    for (const t of occurrencesBetween(at(2026, 3, 2, 8, 15), 0, rule, 0, at(2026, 11, 30))) {
      expect(new Date(t).getHours()).toBe(8);
      expect(new Date(t).getMinutes()).toBe(15);
    }
  });

  it('parses stored rules defensively and describes them', () => {
    expect(parseRecurrence('{"freq":"yearly"}')).toBeNull();
    expect(parseRecurrence('not json')).toBeNull();
    expect(parseRecurrence('{"freq":"weekly","interval":0,"weekdays":[5,1,1,9]}')).toEqual({ freq: 'weekly', interval: 1, weekdays: [1, 5], until: null, count: null });
    const fmt = () => 'Jan 5';
    expect(describeRecurrence({ freq: 'weekly', interval: 2, weekdays: [1, 3] }, at(2026, 12, 2), fmt)).toBe('Every 2 weeks on Mon, Wed');
    expect(describeRecurrence({ freq: 'daily', interval: 1, until: 1 }, at(2026, 12, 2), fmt)).toBe('Daily until Jan 5');
    expect(describeRecurrence(null, 0, fmt)).toBe('Does not repeat');
  });
});

describe('events repository', () => {
  it('expands series, deletes and detaches single occurrences', async () => {
    const db = await createTestDb();
    const id = await eventsRepo.create(db, {
      courseId: null,
      title: 'Problem set group',
      kind: 'study',
      startsAt: at(2026, 12, 1, 16),
      endsAt: at(2026, 12, 1, 17),
      allDay: false,
      recurrence: { freq: 'daily', interval: 1 },
      notes: '',
      reminderMinutes: 10,
    });
    await eventsRepo.create(db, {
      courseId: null,
      title: 'Dentist',
      kind: 'personal',
      startsAt: at(2026, 12, 2, 10),
      endsAt: null,
      allDay: false,
      recurrence: null,
      notes: '',
      reminderMinutes: null,
    });
    const week = await eventsRepo.occurrences(db, at(2026, 12, 1, 0), at(2026, 12, 4, 0));
    expect(week.map((o) => `${o.event.title} ${day(o.startsAt)}`)).toEqual([
      'Problem set group 2026-12-1 16:00',
      'Dentist 2026-12-2 10:00',
      'Problem set group 2026-12-2 16:00',
      'Problem set group 2026-12-3 16:00',
    ]);
    expect(week[0]!.endsAt).toBe(at(2026, 12, 1, 17));

    await eventsRepo.excludeOccurrence(db, id, at(2026, 12, 2, 16));
    const moved = await eventsRepo.detachOccurrence(db, id, at(2026, 12, 3, 16), {
      courseId: null,
      title: 'Problem set group (moved)',
      kind: 'study',
      startsAt: at(2026, 12, 3, 18),
      endsAt: at(2026, 12, 3, 19),
      allDay: false,
      recurrence: { freq: 'daily', interval: 1 },
      notes: '',
      reminderMinutes: 10,
    });
    const after = await eventsRepo.occurrences(db, at(2026, 12, 1, 0), at(2026, 12, 4, 0));
    expect(after.map((o) => `${o.event.title} ${day(o.startsAt)}`)).toEqual([
      'Problem set group 2026-12-1 16:00',
      'Dentist 2026-12-2 10:00',
      'Problem set group (moved) 2026-12-3 18:00',
    ]);
    expect((await eventsRepo.get(db, moved))!.recurrence).toBeNull();
  });

  it('validates input', async () => {
    const db = await createTestDb();
    const base = { courseId: null, title: 'x', kind: 'other' as const, startsAt: at(2026, 12, 1), endsAt: null, allDay: false, recurrence: null, notes: '', reminderMinutes: null };
    await expect(eventsRepo.create(db, { ...base, title: ' ' })).rejects.toThrow('title');
    await expect(eventsRepo.create(db, { ...base, endsAt: at(2026, 11, 30) })).rejects.toThrow('after the start');
  });

  it('stores exam study plans and keeps finished blocks when a plan is removed', async () => {
    const db = await createTestDb();
    await db.runAsync("INSERT INTO courses (id, name, code, professor, color, icon, sort_order, created_at, updated_at) VALUES ('c1', 'Signals', '', '', '#000', 'book', 0, 0, 0)");
    await db.runAsync("INSERT INTO exams (id, course_id, title, starts_at, created_at, updated_at) VALUES ('x1', 'c1', 'Midterm', ?, 0, 0)", [at(2026, 12, 20)]);
    const block = (d: number) => ({ courseId: 'c1', title: 'Review', kind: 'study' as const, startsAt: at(2026, 12, d, 18), endsAt: at(2026, 12, d, 19), allDay: false, recurrence: null, notes: '', reminderMinutes: 0 });
    const [first] = await eventsRepo.addPlan(db, 'x1', [block(10), block(12), block(14)]);
    await eventsRepo.setDone(db, first!, true);
    await eventsRepo.removePlan(db, 'x1');
    const left = await eventsRepo.listPlan(db, 'x1');
    expect(left.map((e) => e.id)).toEqual([first]);
    // Deleting the exam removes its plan entirely.
    await db.runAsync("DELETE FROM exams WHERE id = 'x1'");
    expect(await eventsRepo.listPlan(db, 'x1')).toEqual([]);
  });
});

describe('day view layout', () => {
  const entry = (key: string, h1: number, h2: number) => ({
    key,
    at: at(2026, 12, 2, h1),
    endAt: at(2026, 12, 2, h2),
    allDay: false,
    kind: 'event' as const,
    title: key,
    detail: '',
    color: null,
  });

  it('puts overlapping entries side by side and separate ones full width', () => {
    {
      const placed = layoutTimed([entry('a', 9, 11), entry('b', 10, 12), entry('c', 13, 14)], at(2026, 12, 2, 0), 7, 24);
      const byKey = Object.fromEntries(placed.map((p) => [p.entry.key, p]));
      expect([byKey.a!.column, byKey.a!.columns]).toEqual([0, 2]);
      expect([byKey.b!.column, byKey.b!.columns]).toEqual([1, 2]);
      expect([byKey.c!.column, byKey.c!.columns]).toEqual([0, 1]);
      expect(byKey.a!.top).toBe(2 * HOUR);
    }
  });
});
