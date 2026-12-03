import { CardState, MASTERED_STABILITY_DAYS } from '@/features/flashcards/srs';
import type { ID } from '@/types/models';
import { addDays, calendarDaysBetween, DAY_MS, startOfDay } from '@/utils/date';

import type { SqlDatabase, SqlValue } from '../types';
import { practiceRepo, type WeakTopic } from './practice';
import { distributeAcrossDays } from './studySessions';

/**
 * Read-only queries behind the Analytics screen. Each function takes the
 * database, a half-open [from, to) range of local midnights and an optional
 * course filter, and returns plain numbers. Nothing is estimated: every value
 * is counted from stored rows.
 */

export type AnalyticsRange = { from: number; to: number };
export type AnalyticsFilter = { courseId?: ID | null };

type SpanRow = { course_id: string | null; started_at: number; ended_at: number; duration_seconds: number };

async function sessionsOverlapping(db: SqlDatabase, range: AnalyticsRange | null, opts: AnalyticsFilter): Promise<SpanRow[]> {
  const where = ['duration_seconds > 0'];
  const params: SqlValue[] = [];
  if (range) {
    where.push('ended_at > ? AND started_at < ?');
    params.push(range.from, range.to);
  }
  if (opts.courseId) {
    where.push('course_id = ?');
    params.push(opts.courseId);
  }
  return db.getAllAsync<SpanRow>(
    `SELECT course_id, started_at, ended_at, duration_seconds FROM study_sessions WHERE ${where.join(' AND ')} ORDER BY started_at`,
    params,
  );
}

const toSession = (r: SpanRow) => ({ startedAt: r.started_at, endedAt: r.ended_at, durationSeconds: r.duration_seconds });

export type CourseTime = {
  /** Null for sessions logged without a course. */
  courseId: ID | null;
  name: string | null;
  code: string | null;
  color: string | null;
  archived: boolean;
  seconds: number;
};

export type FlashcardActivity = {
  /** Every review recorded in the range. */
  reviews: number;
  /** Reviews of cards that were already in the review stage. */
  matureReviews: number;
  /** Of those, reviews not rated "Again". */
  maturePassed: number;
  /** Current snapshot (not period-bound), suspended cards excluded. */
  stages: { fresh: number; learning: number; young: number; mastered: number };
  suspended: number;
};

export type ScoredAttemptRow = {
  id: ID;
  examId: ID;
  examTitle: string;
  mode: 'practice' | 'simulation';
  submittedAt: number;
  score: number;
  maxScore: number;
};

export type PracticeActivity = {
  /** Submitted attempts in range with every answer graded, oldest first. */
  attempts: ScoredAttemptRow[];
  /** Submitted attempts in range that still have answers awaiting AI or manual grading. */
  awaitingGrading: number;
};

export type WorkloadItem = { id: ID; title: string; at: number; courseId: ID; courseName: string; courseColor: string };

export type Workload = {
  /** Open assignments due in [now, now + assignmentDays). */
  assignments: WorkloadItem[];
  /** Open assignments already past their due date. */
  overdue: number;
  /** Open assignments with no due date. */
  undated: number;
  /** Exams starting in [now, now + examDays). */
  exams: WorkloadItem[];
};

export const analyticsRepo = {
  /**
   * Study seconds per local day in the range (index 0 = range.from),
   * zero-filled. Sessions crossing midnight are split across the days they
   * touched, and parts outside the range are dropped.
   */
  async dailySeconds(db: SqlDatabase, range: AnalyticsRange, opts: AnalyticsFilter = {}): Promise<number[]> {
    const days = Math.max(0, calendarDaysBetween(range.from, range.to));
    const totals = new Array<number>(days).fill(0);
    if (!days) return totals;
    const rows = await sessionsOverlapping(db, range, opts);
    for (const r of rows) {
      for (const part of distributeAcrossDays(toSession(r))) {
        if (part.day < range.from || part.day >= range.to) continue;
        const i = calendarDaysBetween(range.from, part.day);
        if (i >= 0 && i < days) totals[i]! += part.seconds;
      }
    }
    return totals.map((t) => Math.round(t));
  },

  /**
   * Study seconds per course in the range, with the same midnight splitting
   * as `dailySeconds` so the per-course numbers add up to the total. Includes
   * archived courses and a null-course row for unfiled sessions.
   */
  async courseSeconds(db: SqlDatabase, range: AnalyticsRange, opts: AnalyticsFilter = {}): Promise<CourseTime[]> {
    const rows = await sessionsOverlapping(db, range, opts);
    const byCourse = new Map<string | null, number>();
    for (const r of rows) {
      let inRange = 0;
      for (const part of distributeAcrossDays(toSession(r))) {
        if (part.day >= range.from && part.day < range.to) inRange += part.seconds;
      }
      if (inRange > 0) byCourse.set(r.course_id, (byCourse.get(r.course_id) ?? 0) + inRange);
    }
    if (!byCourse.size) return [];
    const ids = [...byCourse.keys()].filter((k): k is string => k != null);
    const courses = ids.length
      ? await db.getAllAsync<{ id: string; name: string; code: string; color: string; archived_at: number | null }>(
          `SELECT id, name, code, color, archived_at FROM courses WHERE id IN (${ids.map(() => '?').join(', ')})`,
          ids,
        )
      : [];
    const info = new Map(courses.map((c) => [c.id, c]));
    return [...byCourse.entries()]
      .map(([courseId, seconds]) => {
        const c = courseId ? info.get(courseId) : undefined;
        return {
          courseId,
          name: c?.name ?? null,
          code: c?.code ?? null,
          color: c?.color ?? null,
          archived: c?.archived_at != null,
          seconds: Math.round(seconds),
        };
      })
      .sort((a, b) => b.seconds - a.seconds);
  },

  /** Every local day (midnight timestamp) with any recorded study, oldest first. */
  async activeDays(db: SqlDatabase, opts: AnalyticsFilter = {}): Promise<number[]> {
    const rows = await sessionsOverlapping(db, null, opts);
    const days = new Set<number>();
    for (const r of rows) {
      for (const part of distributeAcrossDays(toSession(r))) if (part.seconds > 0) days.add(part.day);
    }
    return [...days].sort((a, b) => a - b);
  },

  /** Earliest recorded study session, flashcard review or submitted practice attempt. */
  async firstActivity(db: SqlDatabase, opts: AnalyticsFilter = {}): Promise<number | null> {
    const c = opts.courseId ?? null;
    const row = await db.getFirstAsync<{ s: number | null; r: number | null; a: number | null }>(
      `SELECT
         (SELECT MIN(started_at) FROM study_sessions WHERE duration_seconds > 0 AND (? IS NULL OR course_id = ?)) AS s,
         (SELECT MIN(r.reviewed_at) FROM flashcard_reviews r JOIN flashcards f ON f.id = r.card_id
            JOIN flashcard_decks d ON d.id = f.deck_id WHERE (? IS NULL OR d.course_id = ?)) AS r,
         (SELECT MIN(t.submitted_at) FROM exam_attempts t JOIN practice_exams e ON e.id = t.exam_id
            WHERE t.submitted_at IS NOT NULL AND (? IS NULL OR e.course_id = ?)) AS a`,
      [c, c, c, c, c, c],
    );
    const values = [row?.s, row?.r, row?.a].filter((v): v is number => v != null);
    return values.length ? Math.min(...values) : null;
  },

  async flashcards(db: SqlDatabase, range: AnalyticsRange, opts: AnalyticsFilter = {}): Promise<FlashcardActivity> {
    const c = opts.courseId ?? null;
    const reviews = await db.getFirstAsync<{ total: number; mature: number | null; passed: number | null }>(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN r.state = ${CardState.Review} THEN 1 ELSE 0 END) AS mature,
              SUM(CASE WHEN r.state = ${CardState.Review} AND r.rating > 1 THEN 1 ELSE 0 END) AS passed
       FROM flashcard_reviews r
       JOIN flashcards f ON f.id = r.card_id
       JOIN flashcard_decks d ON d.id = f.deck_id
       WHERE r.reviewed_at >= ? AND r.reviewed_at < ? AND (? IS NULL OR d.course_id = ?)`,
      [range.from, range.to, c, c],
    );
    const stages = await db.getFirstAsync<{
      fresh: number | null;
      learning: number | null;
      young: number | null;
      mastered: number | null;
      suspended: number | null;
    }>(
      `SELECT
         SUM(CASE WHEN f.suspended = 0 AND f.state = ${CardState.New} THEN 1 ELSE 0 END) AS fresh,
         SUM(CASE WHEN f.suspended = 0 AND f.state IN (${CardState.Learning}, ${CardState.Relearning}) THEN 1 ELSE 0 END) AS learning,
         SUM(CASE WHEN f.suspended = 0 AND f.state = ${CardState.Review} AND f.stability < ${MASTERED_STABILITY_DAYS} THEN 1 ELSE 0 END) AS young,
         SUM(CASE WHEN f.suspended = 0 AND f.state = ${CardState.Review} AND f.stability >= ${MASTERED_STABILITY_DAYS} THEN 1 ELSE 0 END) AS mastered,
         SUM(CASE WHEN f.suspended != 0 THEN 1 ELSE 0 END) AS suspended
       FROM flashcards f JOIN flashcard_decks d ON d.id = f.deck_id
       WHERE (? IS NULL OR d.course_id = ?)`,
      [c, c],
    );
    return {
      reviews: reviews?.total ?? 0,
      matureReviews: reviews?.mature ?? 0,
      maturePassed: reviews?.passed ?? 0,
      stages: {
        fresh: stages?.fresh ?? 0,
        learning: stages?.learning ?? 0,
        young: stages?.young ?? 0,
        mastered: stages?.mastered ?? 0,
      },
      suspended: stages?.suspended ?? 0,
    };
  },

  async practice(db: SqlDatabase, range: AnalyticsRange, opts: AnalyticsFilter = {}): Promise<PracticeActivity> {
    const c = opts.courseId ?? null;
    const rows = await db.getAllAsync<{
      id: string;
      exam_id: string;
      title: string;
      mode: 'practice' | 'simulation';
      submitted_at: number;
      score: number | null;
      max_score: number | null;
      pending: number;
    }>(
      `SELECT t.id, t.exam_id, e.title, t.mode, t.submitted_at, t.score, t.max_score,
              EXISTS (SELECT 1 FROM attempt_answers a WHERE a.attempt_id = t.id AND a.points_awarded IS NULL) AS pending
       FROM exam_attempts t JOIN practice_exams e ON e.id = t.exam_id
       WHERE t.submitted_at IS NOT NULL AND t.submitted_at >= ? AND t.submitted_at < ?
         AND (? IS NULL OR e.course_id = ?)
       ORDER BY t.submitted_at, t.id`,
      [range.from, range.to, c, c],
    );
    let awaitingGrading = 0;
    const attempts: ScoredAttemptRow[] = [];
    for (const r of rows) {
      if (r.pending) {
        awaitingGrading++;
        continue;
      }
      if (r.score == null || r.max_score == null || r.max_score <= 0) continue;
      attempts.push({
        id: r.id,
        examId: r.exam_id,
        examTitle: r.title,
        mode: r.mode,
        submittedAt: r.submitted_at,
        score: r.score,
        maxScore: r.max_score,
      });
    }
    return { attempts, awaitingGrading };
  },

  /**
   * Per-topic accuracy from graded answers of attempts submitted since the
   * start of the range (ranges never end before today, so no upper bound).
   */
  async topics(db: SqlDatabase, range: AnalyticsRange, opts: AnalyticsFilter & { minAnswers?: number } = {}): Promise<WeakTopic[]> {
    return practiceRepo.weakTopics(db, {
      courseId: opts.courseId ?? undefined,
      since: range.from,
      minAnswers: opts.minAnswers,
    });
  },

  /** Open assignments and exams coming up, for active courses only. */
  async workload(
    db: SqlDatabase,
    now: number,
    opts: AnalyticsFilter & { assignmentDays?: number; examDays?: number } = {},
  ): Promise<Workload> {
    const c = opts.courseId ?? null;
    const assignmentEnd = now + (opts.assignmentDays ?? 14) * DAY_MS;
    const examEnd = now + (opts.examDays ?? 30) * DAY_MS;
    type Row = { id: string; title: string; at: number; course_id: string; c_name: string; c_color: string };
    const map = (r: Row): WorkloadItem => ({
      id: r.id,
      title: r.title,
      at: r.at,
      courseId: r.course_id,
      courseName: r.c_name,
      courseColor: r.c_color,
    });
    const [assignments, counts, exams] = await Promise.all([
      db.getAllAsync<Row>(
        `SELECT a.id, a.title, a.due_at AS at, a.course_id, c.name AS c_name, c.color AS c_color
         FROM assignments a JOIN courses c ON c.id = a.course_id
         WHERE a.status != 'done' AND c.archived_at IS NULL AND a.due_at >= ? AND a.due_at < ?
           AND (? IS NULL OR a.course_id = ?)
         ORDER BY a.due_at`,
        [now, assignmentEnd, c, c],
      ),
      db.getFirstAsync<{ overdue: number | null; undated: number | null }>(
        `SELECT SUM(CASE WHEN a.due_at IS NOT NULL AND a.due_at < ? THEN 1 ELSE 0 END) AS overdue,
                SUM(CASE WHEN a.due_at IS NULL THEN 1 ELSE 0 END) AS undated
         FROM assignments a JOIN courses c ON c.id = a.course_id
         WHERE a.status != 'done' AND c.archived_at IS NULL AND (? IS NULL OR a.course_id = ?)`,
        [now, c, c],
      ),
      db.getAllAsync<Row>(
        `SELECT e.id, e.title, e.starts_at AS at, e.course_id, c.name AS c_name, c.color AS c_color
         FROM exams e JOIN courses c ON c.id = e.course_id
         WHERE c.archived_at IS NULL AND e.starts_at >= ? AND e.starts_at < ?
           AND (? IS NULL OR e.course_id = ?)
         ORDER BY e.starts_at`,
        [now, examEnd, c, c],
      ),
    ]);
    return {
      assignments: assignments.map(map),
      overdue: counts?.overdue ?? 0,
      undated: counts?.undated ?? 0,
      exams: exams.map(map),
    };
  },

  /**
   * The semester whose dates contain `now`: the preferred (current) semester
   * if it qualifies, otherwise the latest-starting one that does. Semesters
   * without both dates never qualify.
   */
  async semesterFor(
    db: SqlDatabase,
    now: number,
    preferredId: ID | null = null,
  ): Promise<{ id: ID; name: string; start: number; end: number } | null> {
    const today = startOfDay(now);
    const rows = await db.getAllAsync<{ id: string; name: string; start_date: number; end_date: number }>(
      `SELECT id, name, start_date, end_date FROM semesters
       WHERE start_date IS NOT NULL AND end_date IS NOT NULL AND start_date < ? AND end_date >= ?
       ORDER BY start_date DESC`,
      [addDays(today, 1), today],
    );
    const pick = rows.find((r) => r.id === preferredId) ?? rows[0];
    return pick ? { id: pick.id, name: pick.name, start: pick.start_date, end: pick.end_date } : null;
  },
};
