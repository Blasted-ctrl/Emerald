import { occurrencesBetween, parseRecurrence, type Recurrence } from '@/features/calendar/recurrence';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

export type EventKind = 'study' | 'deadline' | 'class' | 'personal' | 'other';

export const EVENT_KINDS: { value: EventKind; label: string }[] = [
  { value: 'study', label: 'Study' },
  { value: 'class', label: 'Class' },
  { value: 'deadline', label: 'Deadline' },
  { value: 'personal', label: 'Personal' },
  { value: 'other', label: 'Other' },
];

export type CalendarEvent = {
  id: ID;
  courseId: ID | null;
  title: string;
  kind: EventKind;
  startsAt: number;
  endsAt: number | null;
  allDay: boolean;
  recurrence: Recurrence | null;
  notes: string;
  /** Minutes before the start to remind, or null for no reminder. */
  reminderMinutes: number | null;
  /** Occurrence starts deleted from a repeating series. */
  exdates: number[];
  /** Set when the event is a block in an exam's study plan. */
  planExamId: ID | null;
  doneAt: number | null;
  createdAt: number;
  updatedAt: number;
  courseName: string | null;
  courseColor: string | null;
};

/** One concrete occurrence of an event in time. */
export type Occurrence = { event: CalendarEvent; startsAt: number; endsAt: number | null };

export type EventInput = {
  courseId: ID | null;
  title: string;
  kind: EventKind;
  startsAt: number;
  endsAt: number | null;
  allDay: boolean;
  recurrence: Recurrence | null;
  notes: string;
  reminderMinutes: number | null;
  planExamId?: ID | null;
};

type Row = {
  id: string;
  course_id: string | null;
  title: string;
  kind: string;
  starts_at: number;
  ends_at: number | null;
  all_day: number;
  recurrence: string | null;
  notes: string;
  reminder_minutes: number | null;
  exdates: string | null;
  plan_exam_id: string | null;
  done_at: number | null;
  created_at: number;
  updated_at: number;
  course_name: string | null;
  course_color: string | null;
};

function parseExdates(text: string | null): number[] {
  if (!text) return [];
  try {
    const v = JSON.parse(text) as unknown;
    return Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : [];
  } catch {
    return [];
  }
}

const map = (r: Row): CalendarEvent => ({
  id: r.id,
  courseId: r.course_id,
  title: r.title,
  kind: (['study', 'deadline', 'class', 'personal', 'other'] as const).includes(r.kind as EventKind) ? (r.kind as EventKind) : 'other',
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  allDay: r.all_day === 1,
  recurrence: parseRecurrence(r.recurrence),
  notes: r.notes,
  reminderMinutes: r.reminder_minutes,
  exdates: parseExdates(r.exdates),
  planExamId: r.plan_exam_id,
  doneAt: r.done_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  courseName: r.course_name,
  courseColor: r.course_color,
});

const SELECT = `SELECT e.*, c.name AS course_name, c.color AS course_color FROM calendar_events e LEFT JOIN courses c ON c.id = e.course_id`;

export function validateEvent(input: EventInput): string | null {
  if (!input.title.trim()) return 'Give the event a title';
  if (input.title.trim().length > 160) return 'Keep the title under 160 characters';
  if (!Number.isFinite(input.startsAt)) return 'Choose when it starts';
  if (input.endsAt != null && input.endsAt <= input.startsAt) return 'The end must be after the start';
  if (input.endsAt != null && input.endsAt - input.startsAt > 31 * 86_400_000) return 'An event can last at most 31 days';
  if (input.recurrence?.until != null && input.recurrence.until < input.startsAt - 86_400_000) return 'The repeat end date is before the first event';
  if (input.reminderMinutes != null && (input.reminderMinutes < 0 || input.reminderMinutes > 7 * 24 * 60)) return 'Reminders can be up to a week before';
  return null;
}

const duration = (e: Pick<CalendarEvent, 'startsAt' | 'endsAt'>) => (e.endsAt == null ? 0 : e.endsAt - e.startsAt);

export const eventsRepo = {
  async get(db: SqlDatabase, id: ID): Promise<CalendarEvent | null> {
    const row = await db.getFirstAsync<Row>(`${SELECT} WHERE e.id = ?`, [id]);
    return row ? map(row) : null;
  },

  async create(db: SqlDatabase, input: EventInput, now = Date.now()): Promise<ID> {
    const error = validateEvent(input);
    if (error) throw new Error(error);
    const id = createId(now);
    await db.runAsync(
      `INSERT INTO calendar_events (id, course_id, title, kind, starts_at, ends_at, all_day, recurrence, notes, reminder_minutes, plan_exam_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.courseId,
        input.title.trim(),
        input.kind,
        input.startsAt,
        input.endsAt,
        input.allDay ? 1 : 0,
        input.recurrence ? JSON.stringify(input.recurrence) : null,
        input.notes.trim(),
        input.reminderMinutes,
        input.planExamId ?? null,
        now,
        now,
      ],
    );
    return id;
  },

  /** Updates the whole event (every occurrence of a series). */
  async update(db: SqlDatabase, id: ID, input: EventInput, now = Date.now()): Promise<void> {
    const error = validateEvent(input);
    if (error) throw new Error(error);
    await db.runAsync(
      `UPDATE calendar_events SET course_id = ?, title = ?, kind = ?, starts_at = ?, ends_at = ?, all_day = ?, recurrence = ?, notes = ?, reminder_minutes = ?, updated_at = ?
       WHERE id = ?`,
      [
        input.courseId,
        input.title.trim(),
        input.kind,
        input.startsAt,
        input.endsAt,
        input.allDay ? 1 : 0,
        input.recurrence ? JSON.stringify(input.recurrence) : null,
        input.notes.trim(),
        input.reminderMinutes,
        now,
        id,
      ],
    );
  },

  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM calendar_events WHERE id = ?', [id]);
  },

  /** Deletes one occurrence of a repeating event. */
  async excludeOccurrence(db: SqlDatabase, id: ID, occurrenceStart: number, now = Date.now()): Promise<void> {
    const event = await this.get(db, id);
    if (!event) return;
    const exdates = [...new Set([...event.exdates, occurrenceStart])].sort((a, b) => a - b);
    await db.runAsync('UPDATE calendar_events SET exdates = ?, updated_at = ? WHERE id = ?', [JSON.stringify(exdates), now, id]);
  },

  /**
   * Changes a single occurrence of a series: that occurrence is removed from
   * the series and saved as its own one-off event. Returns the new event id.
   */
  async detachOccurrence(db: SqlDatabase, id: ID, occurrenceStart: number, input: EventInput, now = Date.now()): Promise<ID> {
    let newId = '';
    await db.transaction(async () => {
      await this.excludeOccurrence(db, id, occurrenceStart, now);
      newId = await this.create(db, { ...input, recurrence: null }, now);
    });
    return newId;
  },

  async setDone(db: SqlDatabase, id: ID, done: boolean, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE calendar_events SET done_at = ?, updated_at = ? WHERE id = ?', [done ? now : null, now, id]);
  },

  /** Every occurrence overlapping [from, to), sorted by start. */
  async occurrences(db: SqlDatabase, from: number, to: number): Promise<Occurrence[]> {
    const rows = await db.getAllAsync<Row>(
      `${SELECT}
       WHERE e.starts_at < ?1
         AND (e.recurrence IS NOT NULL OR COALESCE(e.ends_at, e.starts_at) >= ?2)`,
      [to, from],
    );
    const out: Occurrence[] = [];
    for (const event of rows.map(map)) {
      const dur = duration(event);
      for (const start of occurrencesBetween(event.startsAt, dur, event.recurrence, from, to, event.exdates)) {
        out.push({ event, startsAt: start, endsAt: event.endsAt == null ? null : start + dur });
      }
    }
    return out.sort((a, b) => a.startsAt - b.startsAt || a.event.title.localeCompare(b.event.title));
  },

  async listPlan(db: SqlDatabase, examId: ID): Promise<CalendarEvent[]> {
    const rows = await db.getAllAsync<Row>(`${SELECT} WHERE e.plan_exam_id = ? ORDER BY e.starts_at`, [examId]);
    return rows.map(map);
  },

  /** Adds a confirmed study plan's blocks in one transaction. */
  async addPlan(db: SqlDatabase, examId: ID, blocks: Omit<EventInput, 'planExamId'>[], now = Date.now()): Promise<ID[]> {
    for (const b of blocks) {
      const error = validateEvent(b);
      if (error) throw new Error(error);
    }
    const ids: ID[] = [];
    await db.transaction(async () => {
      for (const [i, b] of blocks.entries()) ids.push(await this.create(db, { ...b, planExamId: examId }, now + i));
    });
    return ids;
  },

  /** Removes the plan's blocks that have not been ticked off; finished ones stay as a record. */
  async removePlan(db: SqlDatabase, examId: ID): Promise<void> {
    await db.runAsync('DELETE FROM calendar_events WHERE plan_exam_id = ? AND done_at IS NULL', [examId]);
  },
};
