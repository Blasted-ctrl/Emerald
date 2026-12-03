import { completion, parseState, type LessonState, type Progress } from '@/features/lessons/progress';
import { LESSON_SCHEMA_VERSION, parseLessonContent, validateLesson, type LessonContent } from '@/features/lessons/schema';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

export type LessonOrigin = 'user' | 'ai';

export type LessonInput = {
  title: string;
  summary: string;
  courseId: ID | null;
  conceptId: ID | null;
  /** Validated with the lesson schema before anything is written. */
  content: unknown;
};

export type LessonMeta = {
  id: ID;
  title: string;
  summary: string;
  courseId: ID | null;
  courseName: string | null;
  courseColor: string | null;
  conceptId: ID | null;
  conceptName: string | null;
  blockCount: number;
  origin: LessonOrigin;
  createdAt: number;
  updatedAt: number;
};

export type LessonSummary = LessonMeta & {
  /** Null when the lesson has never been opened. */
  progress: { done: number; total: number; completedAt: number | null; updatedAt: number } | null;
};

export type Lesson = LessonMeta & {
  /** Null when the stored content fails validation (it is then not played). */
  content: LessonContent | null;
  errors: string[];
};

/** What an answer is evidence of; written only when the lesson has a concept. */
export type LessonEvidence = {
  blockId: string;
  outcome: number;
  kind: 'recall' | 'procedure' | 'explanation' | 'modeling';
};

type Row = {
  id: string;
  title: string;
  summary: string;
  course_id: string | null;
  concept_id: string | null;
  schema_version: number;
  content: string;
  block_count: number;
  origin: string;
  created_at: number;
  updated_at: number;
  course_name: string | null;
  course_color: string | null;
  concept_name: string | null;
};

type ProgressRow = {
  lesson_id: string;
  run: number;
  current_index: number;
  state: string;
  started_at: number;
  updated_at: number;
  completed_at: number | null;
};

const SELECT = `
  SELECT l.*, co.name AS course_name, co.color AS course_color, k.name AS concept_name
  FROM lessons l LEFT JOIN courses co ON co.id = l.course_id LEFT JOIN concepts k ON k.id = l.concept_id`;

const mapMeta = (r: Row): LessonMeta => ({
  id: r.id,
  title: r.title,
  summary: r.summary,
  courseId: r.course_id,
  courseName: r.course_name,
  courseColor: r.course_color,
  conceptId: r.concept_id,
  conceptName: r.concept_name,
  blockCount: r.block_count,
  origin: r.origin === 'ai' ? 'ai' : 'user',
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const mapProgress = (r: ProgressRow): Progress => ({
  run: r.run,
  currentIndex: r.current_index,
  state: parseState(r.state),
  startedAt: r.started_at,
  updatedAt: r.updated_at,
  completedAt: r.completed_at,
});

export const LESSON_TITLE_MAX = 160;
export const LESSON_SUMMARY_MAX = 1000;

/** Checks the whole input; returns the cleaned content or the first problems. */
export function validateLessonInput(input: LessonInput): { ok: true; content: LessonContent } | { ok: false; error: string } {
  const title = input.title.trim();
  if (!title) return { ok: false, error: 'Give the lesson a title' };
  if (title.length > LESSON_TITLE_MAX) return { ok: false, error: `Keep the title under ${LESSON_TITLE_MAX} characters` };
  if (input.summary.trim().length > LESSON_SUMMARY_MAX) return { ok: false, error: `Keep the summary under ${LESSON_SUMMARY_MAX} characters` };
  const checked = validateLesson(input.content);
  if (!checked.ok) return { ok: false, error: checked.errors.slice(0, 3).join('; ') };
  return { ok: true, content: checked.value };
}

/** Learning evidence from a lesson answer is a self check, one row per run, block and concept. */
const evidenceSourceId = (lessonId: ID, run: number, blockId: string) => `lesson:${lessonId}:${run}:${blockId}`;

export const lessonsRepo = {
  async list(db: SqlDatabase): Promise<LessonSummary[]> {
    const rows = await db.getAllAsync<Row & { p_state: string | null; p_completed: number | null; p_updated: number | null }>(
      `SELECT l.*, co.name AS course_name, co.color AS course_color, k.name AS concept_name,
              p.state AS p_state, p.completed_at AS p_completed, p.updated_at AS p_updated
       FROM lessons l
       LEFT JOIN courses co ON co.id = l.course_id
       LEFT JOIN concepts k ON k.id = l.concept_id
       LEFT JOIN lesson_progress p ON p.lesson_id = l.id
       ORDER BY COALESCE(p.updated_at, l.updated_at) DESC`,
    );
    return rows.map((r) => {
      const meta = mapMeta(r);
      if (r.p_updated == null) return { ...meta, progress: null };
      const parsed = parseLessonContent(r.content);
      const c = parsed.ok ? completion(parsed.value.blocks, parseState(r.p_state)) : { done: 0, total: r.block_count };
      return { ...meta, progress: { ...c, completedAt: r.p_completed, updatedAt: r.p_updated } };
    });
  },

  async get(db: SqlDatabase, id: ID): Promise<Lesson | null> {
    const r = await db.getFirstAsync<Row>(`${SELECT} WHERE l.id = ?`, [id]);
    if (!r) return null;
    const parsed = parseLessonContent(r.content);
    return { ...mapMeta(r), content: parsed.ok ? parsed.value : null, errors: parsed.ok ? [] : parsed.errors };
  },

  async create(db: SqlDatabase, input: LessonInput, now = Date.now(), origin: LessonOrigin = 'user'): Promise<ID> {
    const checked = validateLessonInput(input);
    if (!checked.ok) throw new Error(checked.error);
    const id = createId(now);
    await db.runAsync(
      `INSERT INTO lessons (id, title, summary, course_id, concept_id, schema_version, content, block_count, origin, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.title.trim(),
        input.summary.trim(),
        input.courseId,
        input.conceptId,
        LESSON_SCHEMA_VERSION,
        JSON.stringify(checked.content),
        checked.content.blocks.length,
        origin,
        now,
        now,
      ],
    );
    return id;
  },

  async update(db: SqlDatabase, id: ID, input: LessonInput, now = Date.now()): Promise<void> {
    const checked = validateLessonInput(input);
    if (!checked.ok) throw new Error(checked.error);
    const r = await db.runAsync(
      'UPDATE lessons SET title = ?, summary = ?, course_id = ?, concept_id = ?, schema_version = ?, content = ?, block_count = ?, updated_at = ? WHERE id = ?',
      [input.title.trim(), input.summary.trim(), input.courseId, input.conceptId, LESSON_SCHEMA_VERSION, JSON.stringify(checked.content), checked.content.blocks.length, now, id],
    );
    if (r.changes === 0) throw new Error('That lesson no longer exists');
  },

  /** Removes the lesson, its progress and the cards embedding it. Evidence it produced stays. */
  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM lessons WHERE id = ?', [id]);
  },

  async getProgress(db: SqlDatabase, lessonId: ID): Promise<Progress | null> {
    const r = await db.getFirstAsync<ProgressRow>('SELECT * FROM lesson_progress WHERE lesson_id = ?', [lessonId]);
    return r ? mapProgress(r) : null;
  },

  /**
   * Saves where the student is and what they did, and (in the same
   * transaction) the learning evidence of an answer when the lesson is linked
   * to a concept. Returns the progress as stored.
   */
  async saveProgress(
    db: SqlDatabase,
    lessonId: ID,
    patch: { currentIndex: number; state: LessonState; completed: boolean },
    evidence: LessonEvidence | null = null,
    now = Date.now(),
  ): Promise<{ progress: Progress; evidenceWritten: number }> {
    let written = 0;
    await db.transaction(async () => {
      const lesson = await db.getFirstAsync<{ title: string; concept_id: string | null }>('SELECT title, concept_id FROM lessons WHERE id = ?', [lessonId]);
      if (!lesson) throw new Error('That lesson no longer exists');
      const existing = await db.getFirstAsync<ProgressRow>('SELECT * FROM lesson_progress WHERE lesson_id = ?', [lessonId]);
      const index = Math.max(0, Math.floor(patch.currentIndex));
      const state = JSON.stringify(patch.state);
      const completedAt = patch.completed ? (existing?.completed_at ?? now) : null;
      if (existing) {
        await db.runAsync('UPDATE lesson_progress SET current_index = ?, state = ?, updated_at = ?, completed_at = ? WHERE lesson_id = ?', [
          index,
          state,
          now,
          completedAt,
          lessonId,
        ]);
      } else {
        await db.runAsync(
          'INSERT INTO lesson_progress (lesson_id, run, current_index, state, started_at, updated_at, completed_at) VALUES (?, 1, ?, ?, ?, ?, ?)',
          [lessonId, index, state, now, now, completedAt],
        );
      }
      if (evidence && lesson.concept_id) {
        const concept = await db.getFirstAsync('SELECT 1 FROM concepts WHERE id = ?', [lesson.concept_id]);
        if (concept) {
          const sourceId = evidenceSourceId(lessonId, existing?.run ?? 1, evidence.blockId);
          const outcome = Math.min(1, Math.max(0, evidence.outcome));
          await db.runAsync("DELETE FROM learning_evidence WHERE source_kind = 'self_check' AND source_id = ?", [sourceId]);
          await db.runAsync(
            `INSERT INTO learning_evidence (id, concept_id, source_kind, source_id, occurred_at, outcome, independent, hints_used, kind, difficulty, confidence, delay_days, notes, created_at)
             VALUES (?, ?, 'self_check', ?, ?, ?, 1, 0, ?, NULL, NULL, NULL, ?, ?)`,
            [createId(now), lesson.concept_id, sourceId, now, outcome, evidence.kind, `Lesson: ${lesson.title}`.slice(0, 300), now],
          );
          written = 1;
        }
      }
    });
    const progress = await lessonsRepo.getProgress(db, lessonId);
    return { progress: progress!, evidenceWritten: written };
  },

  /** Starts the lesson over. Answers already given stay as evidence; the new run records its own. */
  async restart(db: SqlDatabase, lessonId: ID, now = Date.now()): Promise<Progress> {
    await db.runAsync(
      `INSERT INTO lesson_progress (lesson_id, run, current_index, state, started_at, updated_at, completed_at) VALUES (?, 1, 0, '{}', ?, ?, NULL)
       ON CONFLICT(lesson_id) DO UPDATE SET run = run + 1, current_index = 0, state = '{}', started_at = excluded.started_at, updated_at = excluded.updated_at, completed_at = NULL`,
      [lessonId, now, now],
    );
    return (await lessonsRepo.getProgress(db, lessonId))!;
  },

  /** Unfinished lessons that have been started, most recent first (for smart sessions). */
  async inProgress(db: SqlDatabase, limit = 5): Promise<LessonSummary[]> {
    const all = await lessonsRepo.list(db);
    return all.filter((l) => l.progress && l.progress.completedAt == null && l.progress.done < l.progress.total).slice(0, limit);
  },
};
