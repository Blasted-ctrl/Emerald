import { db } from '@/database/client';
import { assignmentsRepo } from '@/database/repositories/assignments';
import { coursesRepo } from '@/database/repositories/courses';
import { eventsRepo, type EventKind } from '@/database/repositories/events';
import { examsRepo } from '@/database/repositories/exams';
import { studySessionsRepo } from '@/database/repositories/studySessions';
import type { Table } from '@/stores/dataStore';
import { addDays, atMinutes, formatDuration, isSameDay, startOfDay } from '@/utils/date';

export type EntryKind = 'class' | 'exam' | 'deadline' | 'study' | 'event';

/** Anything shown on the calendar, normalised. */
export type Entry = {
  key: string;
  at: number;
  endAt: number | null;
  allDay: boolean;
  kind: EntryKind;
  eventKind?: EventKind;
  title: string;
  detail: string;
  color: string | null;
  done?: boolean;
  /** Part of an exam's study plan. */
  plan?: boolean;
  repeats?: boolean;
  href?: { pathname: string; params?: Record<string, string> } | string;
};

export type Day = { day: number; entries: Entry[] };

/** Tables whose changes should refresh the calendar. */
export const CALENDAR_TABLES: Table[] = ['meetings', 'courses', 'exams', 'assignments', 'sessions', 'events'];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Builds `count` days of calendar entries starting at the local day of
 * `from`: class times, exams, deadlines, logged study and calendar events
 * (repeating ones expanded). Multi-day events appear on every day they cover.
 */
export async function loadDays(from: number, count: number): Promise<Day[]> {
  const start = startOfDay(from);
  const end = addDays(start, count);
  const [meetings, exams, assignments, sessions, courses, occurrences] = await Promise.all([
    coursesRepo.listAllActiveMeetings(db()),
    examsRepo.listBetween(db(), start, end),
    assignmentsRepo.listDueBetween(db(), start, end),
    studySessionsRepo.listOverlapping(db(), start, end),
    coursesRepo.list(db(), { includeArchived: true }),
    eventsRepo.occurrences(db(), start, end),
  ]);
  const courseById = new Map(courses.map((c) => [c.id, c]));

  const days: Day[] = [];
  for (let i = 0; i < count; i++) {
    const day = addDays(start, i);
    const dayEnd = addDays(day, 1);
    const weekday = new Date(day).getDay();
    const entries: Entry[] = [
      ...meetings
        .filter((m) => m.weekday === weekday)
        .map<Entry>((m) => ({
          key: `m${m.id}`,
          at: atMinutes(day, m.startMinute),
          endAt: atMinutes(day, m.endMinute),
          allDay: false,
          kind: 'class',
          title: m.course.name,
          detail: [cap(m.kind), m.location].filter(Boolean).join('  ·  '),
          color: m.course.color,
          href: `/courses/${m.courseId}`,
        })),
      ...exams
        .filter((e) => isSameDay(e.startsAt, day))
        .map<Entry>((e) => ({
          key: `e${e.id}`,
          at: e.startsAt,
          endAt: e.durationMinutes ? e.startsAt + e.durationMinutes * 60_000 : null,
          allDay: false,
          kind: 'exam',
          title: e.title,
          detail: ['Exam', e.course.code || e.course.name, e.location].filter(Boolean).join('  ·  '),
          color: e.course.color,
          href: { pathname: '/exam-form', params: { id: e.id } },
        })),
      ...assignments
        .filter((a) => a.dueAt != null && isSameDay(a.dueAt, day))
        .map<Entry>((a) => ({
          key: `a${a.id}`,
          at: a.dueAt!,
          endAt: null,
          allDay: false,
          kind: 'deadline',
          title: a.title,
          detail: `Due  ·  ${a.course.code || a.course.name}`,
          color: a.course.color,
          done: a.status === 'done',
          href: { pathname: '/assignment-form', params: { id: a.id } },
        })),
      ...sessions
        .filter((s) => isSameDay(s.startedAt, day))
        .map<Entry>((s) => {
          const c = s.courseId ? courseById.get(s.courseId) : undefined;
          return {
            key: `s${s.id}`,
            at: s.startedAt,
            endAt: s.endedAt,
            allDay: false,
            kind: 'study',
            title: s.goal || (c ? `Studied ${c.name}` : 'Study session'),
            detail: `Studied ${formatDuration(s.durationSeconds)}`,
            color: c?.color ?? null,
          };
        }),
      ...occurrences
        .filter((o) => o.startsAt < dayEnd && (o.endsAt ?? o.startsAt + 1) > day)
        .map<Entry>((o) => {
          const e = o.event;
          const continues = o.startsAt < day;
          return {
            key: `v${e.id}:${o.startsAt}`,
            at: continues ? day : o.startsAt,
            endAt: o.endsAt == null ? null : Math.min(o.endsAt, dayEnd),
            allDay: e.allDay || continues,
            kind: 'event',
            eventKind: e.kind,
            title: e.title,
            detail: [e.planExamId ? 'Study plan' : cap(e.kind), e.courseName, e.recurrence ? 'Repeats' : null].filter(Boolean).join('  ·  '),
            color: e.courseColor,
            done: e.doneAt != null,
            plan: e.planExamId != null,
            repeats: e.recurrence != null,
            href: { pathname: '/event-form', params: { id: e.id, at: String(o.startsAt) } },
          };
        }),
    ].sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.at - b.at);
    days.push({ day, entries });
  }
  return days;
}

/** Time label for an entry: "All day", "Due 23:59", "09:00–10:30". */
export function entryTime(e: Entry, time: (ts: number) => string): string {
  if (e.allDay) return 'All day';
  if (e.kind === 'deadline') return `Due ${time(e.at)}`;
  return e.endAt && e.endAt > e.at ? `${time(e.at)}–${time(e.endAt)}` : time(e.at);
}
