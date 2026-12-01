import type { Course, CourseIcon, CourseMeeting, ID, SessionKind, Topic } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

type CourseRow = {
  id: string;
  semester_id: string | null;
  name: string;
  code: string;
  professor: string;
  color: string;
  icon: string;
  archived_at: number | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
};

type MeetingRow = {
  id: string;
  course_id: string;
  weekday: number;
  start_minute: number;
  end_minute: number;
  location: string;
  kind: string;
};

type TopicRow = {
  id: string;
  course_id: string;
  name: string;
  sort_order: number;
  created_at: number;
};

export const mapCourse = (r: CourseRow): Course => ({
  id: r.id,
  semesterId: r.semester_id,
  name: r.name,
  code: r.code,
  professor: r.professor,
  color: r.color,
  icon: r.icon as CourseIcon,
  archivedAt: r.archived_at,
  sortOrder: r.sort_order,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const mapMeeting = (r: MeetingRow): CourseMeeting => ({
  id: r.id,
  courseId: r.course_id,
  weekday: r.weekday,
  startMinute: r.start_minute,
  endMinute: r.end_minute,
  location: r.location,
  kind: r.kind as SessionKind,
});

const mapTopic = (r: TopicRow): Topic => ({
  id: r.id,
  courseId: r.course_id,
  name: r.name,
  sortOrder: r.sort_order,
  createdAt: r.created_at,
});

export type CourseInput = {
  name: string;
  code?: string;
  professor?: string;
  color: string;
  icon: CourseIcon;
  semesterId?: ID | null;
};

export type MeetingInput = Omit<CourseMeeting, 'id' | 'courseId'>;

export type CourseDeletionImpact = {
  /** Deleted together with the course. */
  meetings: number;
  topics: number;
  assignments: number;
  exams: number;
  /** Kept, but moved to "Unfiled". */
  notebooks: number;
  documents: number;
  decks: number;
  practiceExams: number;
  conversations: number;
  studySessions: number;
};

export function validateCourseInput(input: CourseInput): string | null {
  if (!input.name.trim()) return 'Give the course a name';
  if (input.name.trim().length > 120) return 'Keep the name under 120 characters';
  if (!/^#[0-9a-fA-F]{6}$/.test(input.color)) return 'Pick a colour';
  return null;
}

export function validateMeeting(m: MeetingInput): string | null {
  if (m.weekday < 0 || m.weekday > 6) return 'Pick a day';
  if (m.startMinute < 0 || m.endMinute > 1440) return 'Times must be within the day';
  if (m.endMinute <= m.startMinute) return 'End time must be after the start time';
  return null;
}

export const coursesRepo = {
  async list(db: SqlDatabase, opts: { includeArchived?: boolean } = {}): Promise<Course[]> {
    const rows = await db.getAllAsync<CourseRow>(
      `SELECT * FROM courses
       ${opts.includeArchived ? '' : 'WHERE archived_at IS NULL'}
       ORDER BY archived_at IS NOT NULL, sort_order, name COLLATE NOCASE`,
    );
    return rows.map(mapCourse);
  },

  async get(db: SqlDatabase, id: ID): Promise<Course | null> {
    const row = await db.getFirstAsync<CourseRow>('SELECT * FROM courses WHERE id = ?', [id]);
    return row ? mapCourse(row) : null;
  },

  async create(db: SqlDatabase, input: CourseInput, now = Date.now()): Promise<Course> {
    const error = validateCourseInput(input);
    if (error) throw new Error(error);
    const id = createId(now);
    const max = await db.getFirstAsync<{ m: number | null }>(
      'SELECT MAX(sort_order) AS m FROM courses',
    );
    await db.runAsync(
      `INSERT INTO courses (id, semester_id, name, code, professor, color, icon, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.semesterId ?? null,
        input.name.trim(),
        (input.code ?? '').trim(),
        (input.professor ?? '').trim(),
        input.color,
        input.icon,
        (max?.m ?? -1) + 1,
        now,
        now,
      ],
    );
    return (await coursesRepo.get(db, id))!;
  },

  async update(db: SqlDatabase, id: ID, input: CourseInput, now = Date.now()): Promise<void> {
    const error = validateCourseInput(input);
    if (error) throw new Error(error);
    await db.runAsync(
      `UPDATE courses SET semester_id = ?, name = ?, code = ?, professor = ?, color = ?, icon = ?, updated_at = ?
       WHERE id = ?`,
      [
        input.semesterId ?? null,
        input.name.trim(),
        (input.code ?? '').trim(),
        (input.professor ?? '').trim(),
        input.color,
        input.icon,
        now,
        id,
      ],
    );
  },

  async setArchived(db: SqlDatabase, id: ID, archived: boolean, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE courses SET archived_at = ?, updated_at = ? WHERE id = ?', [
      archived ? now : null,
      now,
      id,
    ]);
  },

  async deletionImpact(db: SqlDatabase, id: ID): Promise<CourseDeletionImpact> {
    const row = await db.getFirstAsync<Record<keyof CourseDeletionImpact, number>>(
      `SELECT
        (SELECT COUNT(*) FROM course_meetings WHERE course_id = ?1) AS meetings,
        (SELECT COUNT(*) FROM topics WHERE course_id = ?1) AS topics,
        (SELECT COUNT(*) FROM assignments WHERE course_id = ?1) AS assignments,
        (SELECT COUNT(*) FROM exams WHERE course_id = ?1) AS exams,
        (SELECT COUNT(*) FROM notebooks WHERE course_id = ?1) AS notebooks,
        (SELECT COUNT(*) FROM documents WHERE course_id = ?1) AS documents,
        (SELECT COUNT(*) FROM flashcard_decks WHERE course_id = ?1) AS decks,
        (SELECT COUNT(*) FROM practice_exams WHERE course_id = ?1) AS practiceExams,
        (SELECT COUNT(*) FROM ai_conversations WHERE course_id = ?1) AS conversations,
        (SELECT COUNT(*) FROM study_sessions WHERE course_id = ?1) AS studySessions`,
      [id],
    );
    return row!;
  },

  /**
   * Permanently deletes the course with its meetings, topics, assignments and
   * exams. Notebooks, documents, decks, practice exams, conversations and study
   * history are kept and become unfiled (ON DELETE SET NULL).
   */
  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM courses WHERE id = ?', [id]);
  },

  async listMeetings(db: SqlDatabase, courseId: ID): Promise<CourseMeeting[]> {
    const rows = await db.getAllAsync<MeetingRow>(
      'SELECT * FROM course_meetings WHERE course_id = ? ORDER BY weekday, start_minute',
      [courseId],
    );
    return rows.map(mapMeeting);
  },

  /** All meetings of active courses, with course info, for schedule views. */
  async listAllActiveMeetings(
    db: SqlDatabase,
  ): Promise<(CourseMeeting & { course: Pick<Course, 'id' | 'name' | 'code' | 'color'> })[]> {
    const rows = await db.getAllAsync<
      MeetingRow & { c_name: string; c_code: string; c_color: string }
    >(
      `SELECT m.*, c.name AS c_name, c.code AS c_code, c.color AS c_color
       FROM course_meetings m JOIN courses c ON c.id = m.course_id
       WHERE c.archived_at IS NULL
       ORDER BY m.weekday, m.start_minute`,
    );
    return rows.map((r) => ({
      ...mapMeeting(r),
      course: { id: r.course_id, name: r.c_name, code: r.c_code, color: r.c_color },
    }));
  },

  /** Replaces the weekly schedule atomically. */
  async replaceMeetings(db: SqlDatabase, courseId: ID, meetings: MeetingInput[]): Promise<void> {
    for (const m of meetings) {
      const error = validateMeeting(m);
      if (error) throw new Error(error);
    }
    await db.transaction(async () => {
      await db.runAsync('DELETE FROM course_meetings WHERE course_id = ?', [courseId]);
      for (const m of meetings) {
        await db.runAsync(
          `INSERT INTO course_meetings (id, course_id, weekday, start_minute, end_minute, location, kind)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [createId(), courseId, m.weekday, m.startMinute, m.endMinute, m.location.trim(), m.kind],
        );
      }
    });
  },

  async listTopics(db: SqlDatabase, courseId: ID): Promise<Topic[]> {
    const rows = await db.getAllAsync<TopicRow>(
      'SELECT * FROM topics WHERE course_id = ? ORDER BY sort_order, created_at',
      [courseId],
    );
    return rows.map(mapTopic);
  },

  async addTopic(db: SqlDatabase, courseId: ID, name: string, now = Date.now()): Promise<Topic> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Topic name is empty');
    const max = await db.getFirstAsync<{ m: number | null }>(
      'SELECT MAX(sort_order) AS m FROM topics WHERE course_id = ?',
      [courseId],
    );
    const id = createId(now);
    await db.runAsync(
      'INSERT INTO topics (id, course_id, name, sort_order, created_at) VALUES (?, ?, ?, ?, ?)',
      [id, courseId, trimmed, (max?.m ?? -1) + 1, now],
    );
    return { id, courseId, name: trimmed, sortOrder: (max?.m ?? -1) + 1, createdAt: now };
  },

  async renameTopic(db: SqlDatabase, topicId: ID, name: string): Promise<void> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Topic name is empty');
    await db.runAsync('UPDATE topics SET name = ? WHERE id = ?', [trimmed, topicId]);
  },

  async removeTopic(db: SqlDatabase, topicId: ID): Promise<void> {
    await db.runAsync('DELETE FROM topics WHERE id = ?', [topicId]);
  },
};
