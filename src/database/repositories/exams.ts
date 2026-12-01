import type { Course, Exam, ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

type ExamRow = {
  id: string;
  course_id: string;
  title: string;
  starts_at: number;
  duration_minutes: number | null;
  location: string;
  weight_percent: number | null;
  notes: string;
  created_at: number;
  updated_at: number;
};

export type ExamWithCourse = Exam & { course: Pick<Course, 'id' | 'name' | 'code' | 'color'> };

const mapExam = (r: ExamRow): Exam => ({
  id: r.id,
  courseId: r.course_id,
  title: r.title,
  startsAt: r.starts_at,
  durationMinutes: r.duration_minutes,
  location: r.location,
  weightPercent: r.weight_percent,
  notes: r.notes,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export type ExamInput = {
  courseId: ID;
  title: string;
  startsAt: number;
  durationMinutes?: number | null;
  location?: string;
  weightPercent?: number | null;
  notes?: string;
};

export function validateExam(input: ExamInput): string | null {
  if (!input.courseId) return 'Pick a course';
  if (!input.title.trim()) return 'Give the exam a title';
  if (!Number.isFinite(input.startsAt)) return 'Pick a date and time';
  if (input.durationMinutes != null && (input.durationMinutes <= 0 || input.durationMinutes > 1440))
    return 'Duration must be between 1 and 1440 minutes';
  if (input.weightPercent != null && (input.weightPercent < 0 || input.weightPercent > 100))
    return 'Weight must be between 0 and 100%';
  return null;
}

export const examsRepo = {
  async get(db: SqlDatabase, id: ID): Promise<Exam | null> {
    const row = await db.getFirstAsync<ExamRow>('SELECT * FROM exams WHERE id = ?', [id]);
    return row ? mapExam(row) : null;
  },

  async listForCourse(db: SqlDatabase, courseId: ID): Promise<Exam[]> {
    const rows = await db.getAllAsync<ExamRow>(
      'SELECT * FROM exams WHERE course_id = ? ORDER BY starts_at',
      [courseId],
    );
    return rows.map(mapExam);
  },

  async listBetween(db: SqlDatabase, from: number, to: number): Promise<ExamWithCourse[]> {
    const rows = await db.getAllAsync<
      ExamRow & { c_name: string; c_code: string; c_color: string }
    >(
      `SELECT e.*, c.name AS c_name, c.code AS c_code, c.color AS c_color
       FROM exams e JOIN courses c ON c.id = e.course_id
       WHERE e.starts_at >= ? AND e.starts_at < ? AND c.archived_at IS NULL
       ORDER BY e.starts_at`,
      [from, to],
    );
    return rows.map((r) => ({
      ...mapExam(r),
      course: { id: r.course_id, name: r.c_name, code: r.c_code, color: r.c_color },
    }));
  },

  async create(db: SqlDatabase, input: ExamInput, now = Date.now()): Promise<ID> {
    const error = validateExam(input);
    if (error) throw new Error(error);
    const id = createId(now);
    await db.runAsync(
      `INSERT INTO exams (id, course_id, title, starts_at, duration_minutes, location, weight_percent, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.courseId,
        input.title.trim(),
        input.startsAt,
        input.durationMinutes ?? null,
        (input.location ?? '').trim(),
        input.weightPercent ?? null,
        (input.notes ?? '').trim(),
        now,
        now,
      ],
    );
    return id;
  },

  async update(db: SqlDatabase, id: ID, input: ExamInput, now = Date.now()): Promise<void> {
    const error = validateExam(input);
    if (error) throw new Error(error);
    await db.runAsync(
      `UPDATE exams SET course_id = ?, title = ?, starts_at = ?, duration_minutes = ?, location = ?, weight_percent = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [
        input.courseId,
        input.title.trim(),
        input.startsAt,
        input.durationMinutes ?? null,
        (input.location ?? '').trim(),
        input.weightPercent ?? null,
        (input.notes ?? '').trim(),
        now,
        id,
      ],
    );
  },

  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM exams WHERE id = ?', [id]);
  },
};
