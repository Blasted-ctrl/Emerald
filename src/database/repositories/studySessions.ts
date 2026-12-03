import type { ID, StudySession, StudySessionKind } from '@/types/models';
import { addDays, startOfDay } from '@/utils/date';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

type SessionRow = {
  id: string;
  course_id: string | null;
  kind: string;
  started_at: number;
  ended_at: number;
  duration_seconds: number;
  goal: string;
  completed: number;
  notes: string;
};

const mapSession = (r: SessionRow): StudySession => ({
  id: r.id,
  courseId: r.course_id,
  kind: r.kind as StudySessionKind,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  durationSeconds: r.duration_seconds,
  goal: r.goal,
  completed: r.completed === 1,
  notes: r.notes,
});

export type SessionInput = {
  courseId: ID | null;
  kind: StudySessionKind;
  startedAt: number;
  endedAt: number;
  durationSeconds: number;
  goal?: string;
  completed?: boolean;
  notes?: string;
};

/**
 * Splits a session's focused seconds across the local days it touched,
 * proportionally to wall-clock overlap. A session from 23:30 to 00:30 counts
 * half on each day.
 */
export function distributeAcrossDays(
  s: Pick<StudySession, 'startedAt' | 'endedAt' | 'durationSeconds'>,
): { day: number; seconds: number }[] {
  const span = s.endedAt - s.startedAt;
  if (span <= 0) return [{ day: startOfDay(s.startedAt), seconds: s.durationSeconds }];
  const out: { day: number; seconds: number }[] = [];
  let cursor = s.startedAt;
  while (cursor < s.endedAt) {
    const day = startOfDay(cursor);
    const next = Math.min(addDays(day, 1), s.endedAt);
    out.push({ day, seconds: (s.durationSeconds * (next - cursor)) / span });
    cursor = next;
  }
  return out;
}

export const studySessionsRepo = {
  async create(db: SqlDatabase, input: SessionInput): Promise<ID> {
    if (input.durationSeconds < 0) throw new Error('Duration cannot be negative');
    if (input.endedAt < input.startedAt) throw new Error('Session ends before it starts');
    const id = createId(input.startedAt);
    await db.runAsync(
      `INSERT INTO study_sessions (id, course_id, kind, started_at, ended_at, duration_seconds, goal, completed, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.courseId,
        input.kind,
        input.startedAt,
        input.endedAt,
        Math.round(input.durationSeconds),
        (input.goal ?? '').trim(),
        input.completed === false ? 0 : 1,
        (input.notes ?? '').trim(),
      ],
    );
    return id;
  },

  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM study_sessions WHERE id = ?', [id]);
  },

  /** Sessions overlapping [from, to). */
  async listOverlapping(db: SqlDatabase, from: number, to: number): Promise<StudySession[]> {
    const rows = await db.getAllAsync<SessionRow>(
      `SELECT * FROM study_sessions WHERE ended_at > ? AND started_at < ? ORDER BY started_at`,
      [from, to],
    );
    return rows.map(mapSession);
  },

  async updateNotes(db: SqlDatabase, id: ID, notes: string): Promise<void> {
    await db.runAsync('UPDATE study_sessions SET notes = ? WHERE id = ?', [notes.trim().slice(0, 4000), id]);
  },

  async recent(db: SqlDatabase, limit = 20) {
    const rows = await db.getAllAsync<SessionRow & { c_name: string | null; c_color: string | null }>(
      `SELECT s.*, c.name AS c_name, c.color AS c_color
       FROM study_sessions s LEFT JOIN courses c ON c.id = s.course_id
       ORDER BY s.started_at DESC LIMIT ?`,
      [limit],
    );
    return rows.map((r) => ({
      ...mapSession(r),
      courseName: r.c_name,
      courseColor: r.c_color,
    }));
  },

  /**
   * Seconds studied per local day for `days` days starting at `from` (a local
   * midnight). Returns one entry per day, zero-filled.
   */
  async secondsPerDay(db: SqlDatabase, from: number, days: number): Promise<number[]> {
    const to = addDays(from, days);
    const sessions = await studySessionsRepo.listOverlapping(db, from, to);
    const totals = new Array<number>(days).fill(0);
    const index = new Map<number, number>();
    for (let i = 0; i < days; i++) index.set(addDays(from, i), i);
    for (const s of sessions) {
      for (const part of distributeAcrossDays(s)) {
        const i = index.get(part.day);
        if (i !== undefined) totals[i]! += part.seconds;
      }
    }
    return totals.map((t) => Math.round(t));
  },

  async secondsByCourse(db: SqlDatabase, from: number, to: number) {
    return db.getAllAsync<{ courseId: string | null; name: string | null; color: string | null; seconds: number }>(
      `SELECT s.course_id AS courseId, c.name AS name, c.color AS color, SUM(s.duration_seconds) AS seconds
       FROM study_sessions s LEFT JOIN courses c ON c.id = s.course_id
       WHERE s.started_at >= ? AND s.started_at < ?
       GROUP BY s.course_id ORDER BY seconds DESC`,
      [from, to],
    );
  },
};
