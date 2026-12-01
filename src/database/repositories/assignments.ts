import type { Assignment, AssignmentStatus, Course, ID, Priority } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

type AssignmentRow = {
  id: string;
  course_id: string;
  topic_id: string | null;
  title: string;
  notes: string;
  due_at: number | null;
  status: string;
  priority: number;
  completed_at: number | null;
  created_at: number;
  updated_at: number;
};

type WithCourseRow = AssignmentRow & { c_name: string; c_code: string; c_color: string };

export type AssignmentWithCourse = Assignment & {
  course: Pick<Course, 'id' | 'name' | 'code' | 'color'>;
};

const mapAssignment = (r: AssignmentRow): Assignment => ({
  id: r.id,
  courseId: r.course_id,
  topicId: r.topic_id,
  title: r.title,
  notes: r.notes,
  dueAt: r.due_at,
  status: r.status as AssignmentStatus,
  priority: r.priority as Priority,
  completedAt: r.completed_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const mapWithCourse = (r: WithCourseRow): AssignmentWithCourse => ({
  ...mapAssignment(r),
  course: { id: r.course_id, name: r.c_name, code: r.c_code, color: r.c_color },
});

const SELECT_WITH_COURSE = `
  SELECT a.*, c.name AS c_name, c.code AS c_code, c.color AS c_color
  FROM assignments a JOIN courses c ON c.id = a.course_id`;

export type AssignmentInput = {
  courseId: ID;
  title: string;
  notes?: string;
  dueAt: number | null;
  priority?: Priority;
  topicId?: ID | null;
};

export function validateAssignment(input: AssignmentInput): string | null {
  if (!input.courseId) return 'Pick a course';
  if (!input.title.trim()) return 'Give the assignment a title';
  return null;
}

export const assignmentsRepo = {
  async get(db: SqlDatabase, id: ID): Promise<Assignment | null> {
    const row = await db.getFirstAsync<AssignmentRow>('SELECT * FROM assignments WHERE id = ?', [
      id,
    ]);
    return row ? mapAssignment(row) : null;
  },

  /** Course task list: open work first by due date, then completed work. */
  async listForCourse(db: SqlDatabase, courseId: ID): Promise<Assignment[]> {
    const rows = await db.getAllAsync<AssignmentRow>(
      `SELECT * FROM assignments WHERE course_id = ?
       ORDER BY status = 'done', due_at IS NULL, due_at, created_at`,
      [courseId],
    );
    return rows.map(mapAssignment);
  },

  /** Open assignments of active courses, soonest first (overdue included). */
  async listOpen(db: SqlDatabase, opts: { dueBefore?: number; limit?: number } = {}) {
    const params: number[] = [];
    let where = `a.status != 'done' AND c.archived_at IS NULL`;
    if (opts.dueBefore != null) {
      where += ' AND a.due_at IS NOT NULL AND a.due_at < ?';
      params.push(opts.dueBefore);
    }
    const rows = await db.getAllAsync<WithCourseRow>(
      `${SELECT_WITH_COURSE} WHERE ${where}
       ORDER BY a.due_at IS NULL, a.due_at, a.priority DESC
       ${opts.limit ? `LIMIT ${Math.floor(opts.limit)}` : ''}`,
      params,
    );
    return rows.map(mapWithCourse);
  },

  async listDueBetween(db: SqlDatabase, from: number, to: number) {
    const rows = await db.getAllAsync<WithCourseRow>(
      `${SELECT_WITH_COURSE}
       WHERE a.due_at >= ? AND a.due_at < ? AND c.archived_at IS NULL
       ORDER BY a.due_at`,
      [from, to],
    );
    return rows.map(mapWithCourse);
  },

  async create(db: SqlDatabase, input: AssignmentInput, now = Date.now()): Promise<ID> {
    const error = validateAssignment(input);
    if (error) throw new Error(error);
    const id = createId(now);
    await db.runAsync(
      `INSERT INTO assignments (id, course_id, topic_id, title, notes, due_at, status, priority, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?)`,
      [
        id,
        input.courseId,
        input.topicId ?? null,
        input.title.trim(),
        (input.notes ?? '').trim(),
        input.dueAt,
        input.priority ?? 1,
        now,
        now,
      ],
    );
    return id;
  },

  async update(db: SqlDatabase, id: ID, input: AssignmentInput, now = Date.now()): Promise<void> {
    const error = validateAssignment(input);
    if (error) throw new Error(error);
    await db.runAsync(
      `UPDATE assignments SET course_id = ?, topic_id = ?, title = ?, notes = ?, due_at = ?, priority = ?, updated_at = ?
       WHERE id = ?`,
      [
        input.courseId,
        input.topicId ?? null,
        input.title.trim(),
        (input.notes ?? '').trim(),
        input.dueAt,
        input.priority ?? 1,
        now,
        id,
      ],
    );
  },

  async setStatus(
    db: SqlDatabase,
    id: ID,
    status: AssignmentStatus,
    now = Date.now(),
  ): Promise<void> {
    await db.runAsync(
      'UPDATE assignments SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?',
      [status, status === 'done' ? now : null, now, id],
    );
  },

  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM assignments WHERE id = ?', [id]);
  },

  /** Completed vs total per active course, used for "course progress". */
  async progressByCourse(db: SqlDatabase) {
    return db.getAllAsync<{
      courseId: string;
      name: string;
      code: string;
      color: string;
      done: number;
      total: number;
    }>(
      `SELECT c.id AS courseId, c.name, c.code, c.color,
              COALESCE(SUM(a.status = 'done'), 0) AS done,
              COUNT(a.id) AS total
       FROM courses c LEFT JOIN assignments a ON a.course_id = c.id
       WHERE c.archived_at IS NULL
       GROUP BY c.id
       ORDER BY c.sort_order, c.name COLLATE NOCASE`,
    );
  },
};
