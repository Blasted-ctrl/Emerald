import { parseAssessment } from '@/features/practice/assessment';
import { parseSpec, type BlueprintSpec } from '@/features/practice/blueprint';
import { clampPoints, gradeAnswer } from '@/features/practice/grading';
import {
  cleanQuestion,
  decodeKey,
  encodeKey,
  validateQuestion,
  type AttemptMode,
  type Difficulty,
  type Grader,
  type Question,
  type QuestionInput,
  type QuestionType,
} from '@/features/practice/model';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase, SqlValue } from '../types';
import { recordExamEvidence } from './learningEvidence';

/**
 * Practice exams, their questions, attempts and answers.
 * Storage formats of question keys and responses: see features/practice/model.
 */

export type PracticeExam = {
  id: ID;
  courseId: ID | null;
  title: string;
  description: string;
  timeLimitMinutes: number | null;
  difficulty: Difficulty | null;
  source: 'manual' | 'ai';
  /** Material the AI used, one line per item (AI exams only). */
  sources: string[];
  /** Snapshot of the blueprint the exam was built from, if any. */
  blueprint: BlueprintSpec | null;
  createdAt: number;
  updatedAt: number;
};

export type PracticeExamSummary = PracticeExam & {
  courseName: string | null;
  courseColor: string | null;
  questionCount: number;
  totalPoints: number;
  /** Submitted attempts. */
  attemptCount: number;
  /** Fractions 0..1 of submitted attempts (null without attempts). */
  bestRatio: number | null;
  lastRatio: number | null;
  lastAttemptAt: number | null;
  /** An attempt that was started and not submitted yet. */
  openAttemptId: ID | null;
};

export type ExamInput = {
  title: string;
  description: string;
  courseId: ID | null;
  timeLimitMinutes: number | null;
  difficulty: Difficulty | null;
};

export type Attempt = {
  id: ID;
  examId: ID;
  mode: AttemptMode;
  startedAt: number;
  submittedAt: number | null;
  score: number | null;
  maxScore: number | null;
  durationSeconds: number | null;
  timeLimitMinutes: number | null;
  /** Submitted answers still waiting for AI or manual grading. */
  pendingCount: number;
};

export type AttemptAnswer = {
  id: ID;
  attemptId: ID;
  questionId: ID;
  response: string | null;
  isCorrect: boolean | null;
  points: number | null;
  grader: Grader | null;
  feedback: string;
  updatedAt: number | null;
};

export type AttemptDetail = {
  attempt: Attempt;
  exam: PracticeExam;
  questions: Question[];
  answers: Record<ID, AttemptAnswer>;
};

export type OpenAttempt = Attempt & { examTitle: string; questionCount: number; answeredCount: number };

export type GradeUpdate = {
  questionId: ID;
  points: number | null;
  isCorrect: boolean | null;
  feedback: string;
  grader: Grader | null;
};

export type WeakTopic = {
  topic: string;
  /** Graded answers on this topic. */
  answered: number;
  correct: number;
  earned: number;
  possible: number;
  /** earned / possible, 0..1. */
  accuracy: number;
  lastAt: number;
};

type ExamRow = {
  id: string;
  course_id: string | null;
  title: string;
  description: string;
  time_limit_minutes: number | null;
  difficulty: string | null;
  source: string;
  sources: string | null;
  blueprint?: string | null;
  created_at: number;
  updated_at: number;
};

type SummaryRow = ExamRow & {
  course_name: string | null;
  course_color: string | null;
  question_count: number;
  total_points: number | null;
  attempt_count: number;
  best_ratio: number | null;
  last_ratio: number | null;
  last_attempt_at: number | null;
  open_attempt_id: string | null;
};

type QuestionRow = {
  id: string;
  exam_id: string;
  position: number;
  type: string;
  prompt: string;
  options: string | null;
  answer: string | null;
  explanation: string;
  points: number;
  topic: string | null;
  tolerance: number | null;
  language: string | null;
  assessment?: string | null;
};

type AttemptRow = {
  id: string;
  exam_id: string;
  mode: string;
  started_at: number;
  submitted_at: number | null;
  score: number | null;
  max_score: number | null;
  duration_seconds: number | null;
  time_limit_minutes: number | null;
  pending_count?: number | null;
};

type AnswerRow = {
  id: string;
  attempt_id: string;
  question_id: string;
  response: string | null;
  is_correct: number | null;
  points_awarded: number | null;
  grader: string | null;
  feedback: string;
  updated_at: number | null;
};

function parseSources(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

const DIFFS = new Set(['easy', 'medium', 'hard', 'mixed']);

const mapExam = (r: ExamRow): PracticeExam => ({
  id: r.id,
  courseId: r.course_id,
  title: r.title,
  description: r.description,
  timeLimitMinutes: r.time_limit_minutes,
  difficulty: r.difficulty && DIFFS.has(r.difficulty) ? (r.difficulty as Difficulty) : null,
  source: r.source === 'ai' ? 'ai' : 'manual',
  sources: parseSources(r.sources),
  blueprint: parseSpec(r.blueprint),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const mapSummary = (r: SummaryRow): PracticeExamSummary => ({
  ...mapExam(r),
  courseName: r.course_name,
  courseColor: r.course_color,
  questionCount: r.question_count,
  totalPoints: r.total_points ?? 0,
  attemptCount: r.attempt_count,
  bestRatio: r.best_ratio,
  lastRatio: r.last_ratio,
  lastAttemptAt: r.last_attempt_at,
  openAttemptId: r.open_attempt_id,
});

const mapQuestion = (r: QuestionRow): Question => ({
  id: r.id,
  examId: r.exam_id,
  position: r.position,
  prompt: r.prompt,
  explanation: r.explanation,
  points: r.points,
  topic: r.topic,
  key: decodeKey({ type: r.type as QuestionType, options: r.options, answer: r.answer, tolerance: r.tolerance, language: r.language }),
  assessment: parseAssessment(r.assessment),
});

const mapAttempt = (r: AttemptRow): Attempt => ({
  id: r.id,
  examId: r.exam_id,
  mode: r.mode === 'simulation' ? 'simulation' : 'practice',
  startedAt: r.started_at,
  submittedAt: r.submitted_at,
  score: r.score,
  maxScore: r.max_score,
  durationSeconds: r.duration_seconds,
  timeLimitMinutes: r.time_limit_minutes,
  pendingCount: r.pending_count ?? 0,
});

const mapAnswer = (r: AnswerRow): AttemptAnswer => ({
  id: r.id,
  attemptId: r.attempt_id,
  questionId: r.question_id,
  response: r.response,
  isCorrect: r.is_correct == null ? null : r.is_correct === 1,
  points: r.points_awarded,
  grader: r.grader === 'auto' || r.grader === 'ai' || r.grader === 'manual' ? r.grader : null,
  feedback: r.feedback,
  updatedAt: r.updated_at,
});

const SELECT_SUMMARY = `
  SELECT e.*, c.name AS course_name, c.color AS course_color,
    (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count,
    (SELECT SUM(q.points) FROM questions q WHERE q.exam_id = e.id) AS total_points,
    (SELECT COUNT(*) FROM exam_attempts t WHERE t.exam_id = e.id AND t.submitted_at IS NOT NULL) AS attempt_count,
    (SELECT MAX(t.score * 1.0 / t.max_score) FROM exam_attempts t
      WHERE t.exam_id = e.id AND t.submitted_at IS NOT NULL AND t.max_score > 0) AS best_ratio,
    (SELECT t.score * 1.0 / t.max_score FROM exam_attempts t
      WHERE t.exam_id = e.id AND t.submitted_at IS NOT NULL AND t.max_score > 0
      ORDER BY t.submitted_at DESC LIMIT 1) AS last_ratio,
    (SELECT MAX(t.submitted_at) FROM exam_attempts t WHERE t.exam_id = e.id) AS last_attempt_at,
    (SELECT t.id FROM exam_attempts t WHERE t.exam_id = e.id AND t.submitted_at IS NULL
      ORDER BY t.started_at DESC LIMIT 1) AS open_attempt_id
  FROM practice_exams e LEFT JOIN courses c ON c.id = e.course_id`;

const SELECT_ATTEMPT = `
  SELECT t.*,
    (SELECT COUNT(*) FROM attempt_answers a WHERE a.attempt_id = t.id AND t.submitted_at IS NOT NULL
      AND a.points_awarded IS NULL) AS pending_count
  FROM exam_attempts t`;

export const MAX_TIME_LIMIT = 600;

export function validateExam(input: ExamInput): string | null {
  const title = input.title.trim();
  if (!title) return 'Give the exam a title';
  if (title.length > 160) return 'Keep the title under 160 characters';
  if (input.description.length > 2000) return 'Keep the description under 2000 characters';
  if (input.timeLimitMinutes != null) {
    if (!Number.isInteger(input.timeLimitMinutes) || input.timeLimitMinutes < 1) return 'The time limit must be at least 1 minute';
    if (input.timeLimitMinutes > MAX_TIME_LIMIT) return `The time limit can be at most ${MAX_TIME_LIMIT} minutes`;
  }
  return null;
}

async function insertQuestion(db: SqlDatabase, examId: ID, position: number, input: QuestionInput, now: number): Promise<ID> {
  const q = cleanQuestion(input);
  const problem = validateQuestion(q);
  if (problem) throw new Error(problem);
  const enc = encodeKey(q.key);
  const id = createId(now);
  await db.runAsync(
    `INSERT INTO questions (id, exam_id, position, type, prompt, options, answer, explanation, points, topic, tolerance, language, assessment)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, examId, position, enc.type, q.prompt, enc.options, enc.answer, q.explanation, q.points, q.topic, enc.tolerance, enc.language, q.assessment ?? null],
  );
  return id;
}

async function touchExam(db: SqlDatabase, examId: ID, now: number) {
  await db.runAsync('UPDATE practice_exams SET updated_at = ? WHERE id = ?', [now, examId]);
}

/** Recomputes an attempt's score from its graded answers; max is the sum of current question points. */
async function recompute(db: SqlDatabase, attemptId: ID): Promise<void> {
  const row = await db.getFirstAsync<{ score: number | null; max: number | null }>(
    `SELECT (SELECT SUM(a.points_awarded) FROM attempt_answers a WHERE a.attempt_id = t.id) AS score,
            (SELECT SUM(q.points) FROM questions q WHERE q.exam_id = t.exam_id) AS max
     FROM exam_attempts t WHERE t.id = ?`,
    [attemptId],
  );
  await db.runAsync('UPDATE exam_attempts SET score = ?, max_score = ? WHERE id = ?', [
    Math.round((row?.score ?? 0) * 100) / 100,
    row?.max ?? 0,
    attemptId,
  ]);
}

async function upsertGrade(db: SqlDatabase, attemptId: ID, g: GradeUpdate, now: number): Promise<void> {
  await db.runAsync(
    `INSERT INTO attempt_answers (id, attempt_id, question_id, response, is_correct, points_awarded, grader, feedback, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?)
     ON CONFLICT(attempt_id, question_id) DO UPDATE SET
       is_correct = excluded.is_correct, points_awarded = excluded.points_awarded,
       grader = excluded.grader, feedback = excluded.feedback, updated_at = excluded.updated_at`,
    [createId(now), attemptId, g.questionId, g.isCorrect == null ? null : g.isCorrect ? 1 : 0, g.points, g.grader, g.feedback, now],
  );
}

export const practiceRepo = {
  // ---- Exams ---------------------------------------------------------------
  async list(db: SqlDatabase, opts: { courseId?: ID } = {}): Promise<PracticeExamSummary[]> {
    const params: SqlValue[] = [];
    let where = '';
    if (opts.courseId) {
      where = 'WHERE e.course_id = ?';
      params.push(opts.courseId);
    }
    const rows = await db.getAllAsync<SummaryRow>(
      `${SELECT_SUMMARY} ${where} ORDER BY COALESCE(last_attempt_at, e.updated_at) DESC`,
      params,
    );
    return rows.map(mapSummary);
  },

  async get(db: SqlDatabase, id: ID): Promise<PracticeExamSummary | null> {
    const row = await db.getFirstAsync<SummaryRow>(`${SELECT_SUMMARY} WHERE e.id = ?`, [id]);
    return row ? mapSummary(row) : null;
  },

  /** Creates an exam, optionally with questions, in one transaction. */
  async create(
    db: SqlDatabase,
    input: ExamInput,
    extra: { source?: 'manual' | 'ai'; sources?: string[]; questions?: QuestionInput[]; blueprint?: BlueprintSpec | null } = {},
    now = Date.now(),
  ): Promise<ID> {
    const problem = validateExam(input);
    if (problem) throw new Error(problem);
    const id = createId(now);
    await db.transaction(async () => {
      await db.runAsync(
        `INSERT INTO practice_exams (id, course_id, title, description, time_limit_minutes, difficulty, source, sources, blueprint, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.courseId,
          input.title.trim(),
          input.description.trim(),
          input.timeLimitMinutes,
          input.difficulty,
          extra.source ?? 'manual',
          extra.sources?.length ? JSON.stringify(extra.sources) : null,
          extra.blueprint ? JSON.stringify(extra.blueprint) : null,
          now,
          now,
        ],
      );
      for (const [i, q] of (extra.questions ?? []).entries()) await insertQuestion(db, id, i, q, now);
    });
    return id;
  },

  async update(db: SqlDatabase, id: ID, input: ExamInput, now = Date.now()): Promise<void> {
    const problem = validateExam(input);
    if (problem) throw new Error(problem);
    await db.runAsync(
      `UPDATE practice_exams SET title = ?, description = ?, course_id = ?, time_limit_minutes = ?, difficulty = ?, updated_at = ?
       WHERE id = ?`,
      [input.title.trim(), input.description.trim(), input.courseId, input.timeLimitMinutes, input.difficulty, now, id],
    );
  },

  /** Deletes the exam with its questions, attempts and answers (cascade). */
  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM practice_exams WHERE id = ?', [id]);
  },

  // ---- Questions -----------------------------------------------------------
  async listQuestions(db: SqlDatabase, examId: ID): Promise<Question[]> {
    const rows = await db.getAllAsync<QuestionRow>('SELECT * FROM questions WHERE exam_id = ? ORDER BY position', [examId]);
    return rows.map(mapQuestion);
  },

  async getQuestion(db: SqlDatabase, id: ID): Promise<Question | null> {
    const row = await db.getFirstAsync<QuestionRow>('SELECT * FROM questions WHERE id = ?', [id]);
    return row ? mapQuestion(row) : null;
  },

  async addQuestion(db: SqlDatabase, examId: ID, input: QuestionInput, now = Date.now()): Promise<ID> {
    let id = '';
    await db.transaction(async () => {
      const max = await db.getFirstAsync<{ m: number | null }>('SELECT MAX(position) AS m FROM questions WHERE exam_id = ?', [examId]);
      id = await insertQuestion(db, examId, (max?.m ?? -1) + 1, input, now);
      await touchExam(db, examId, now);
    });
    return id;
  },

  async updateQuestion(db: SqlDatabase, id: ID, input: QuestionInput, now = Date.now()): Promise<void> {
    const q = cleanQuestion(input);
    const problem = validateQuestion(q);
    if (problem) throw new Error(problem);
    const enc = encodeKey(q.key);
    const existing = await db.getFirstAsync<{ exam_id: string }>('SELECT exam_id FROM questions WHERE id = ?', [id]);
    if (!existing) throw new Error('This question no longer exists');
    await db.transaction(async () => {
      await db.runAsync(
        `UPDATE questions SET type = ?, prompt = ?, options = ?, answer = ?, explanation = ?, points = ?, topic = ?, tolerance = ?, language = ?
         WHERE id = ?`,
        [enc.type, q.prompt, enc.options, enc.answer, q.explanation, q.points, q.topic, enc.tolerance, enc.language, id],
      );
      if (q.assessment !== undefined) await db.runAsync('UPDATE questions SET assessment = ? WHERE id = ?', [q.assessment, id]);
      await touchExam(db, existing.exam_id, now);
    });
  },

  /** Answers to this question in past attempts (removed with it). */
  async answerCount(db: SqlDatabase, questionId: ID): Promise<number> {
    const row = await db.getFirstAsync<{ n: number }>(
      'SELECT COUNT(*) AS n FROM attempt_answers WHERE question_id = ? AND response IS NOT NULL',
      [questionId],
    );
    return row?.n ?? 0;
  },

  async removeQuestion(db: SqlDatabase, id: ID, now = Date.now()): Promise<void> {
    const q = await db.getFirstAsync<{ exam_id: string; position: number }>('SELECT exam_id, position FROM questions WHERE id = ?', [id]);
    if (!q) return;
    await db.transaction(async () => {
      await db.runAsync('DELETE FROM questions WHERE id = ?', [id]);
      await db.runAsync('UPDATE questions SET position = position - 1 WHERE exam_id = ? AND position > ?', [q.exam_id, q.position]);
      await touchExam(db, q.exam_id, now);
    });
  },

  /** Moves a question to `toIndex` (0-based), shifting the others. */
  async moveQuestion(db: SqlDatabase, id: ID, toIndex: number, now = Date.now()): Promise<void> {
    const q = await db.getFirstAsync<{ exam_id: string }>('SELECT exam_id FROM questions WHERE id = ?', [id]);
    if (!q) return;
    const rows = await db.getAllAsync<{ id: string }>('SELECT id FROM questions WHERE exam_id = ? ORDER BY position', [q.exam_id]);
    const ids = rows.map((r) => r.id).filter((x) => x !== id);
    ids.splice(Math.max(0, Math.min(ids.length, toIndex)), 0, id);
    await db.transaction(async () => {
      for (let i = 0; i < ids.length; i++) await db.runAsync('UPDATE questions SET position = ? WHERE id = ?', [i, ids[i]!]);
      await touchExam(db, q.exam_id, now);
    });
  },

  // ---- Attempts ------------------------------------------------------------
  /** Starts an attempt; the time limit is copied so later edits to the exam do not change it. */
  async startAttempt(
    db: SqlDatabase,
    examId: ID,
    opts: { mode: AttemptMode; timeLimitMinutes: number | null },
    now = Date.now(),
  ): Promise<ID> {
    const count = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM questions WHERE exam_id = ?', [examId]);
    if (!count?.n) throw new Error('Add at least one question before starting');
    const limit = opts.timeLimitMinutes;
    if (limit != null && (!Number.isInteger(limit) || limit < 1 || limit > MAX_TIME_LIMIT)) {
      throw new Error(`The time limit must be between 1 and ${MAX_TIME_LIMIT} minutes`);
    }
    const id = createId(now);
    await db.runAsync(
      'INSERT INTO exam_attempts (id, exam_id, mode, started_at, time_limit_minutes) VALUES (?, ?, ?, ?, ?)',
      [id, examId, opts.mode, now, limit],
    );
    return id;
  },

  async getAttempt(db: SqlDatabase, attemptId: ID): Promise<AttemptDetail | null> {
    const row = await db.getFirstAsync<AttemptRow>(`${SELECT_ATTEMPT} WHERE t.id = ?`, [attemptId]);
    if (!row) return null;
    const exam = await db.getFirstAsync<ExamRow>('SELECT * FROM practice_exams WHERE id = ?', [row.exam_id]);
    if (!exam) return null;
    const [questions, answers] = await Promise.all([
      practiceRepo.listQuestions(db, row.exam_id),
      db.getAllAsync<AnswerRow>('SELECT * FROM attempt_answers WHERE attempt_id = ?', [attemptId]),
    ]);
    const byQuestion: Record<ID, AttemptAnswer> = {};
    for (const a of answers) byQuestion[a.question_id] = mapAnswer(a);
    return { attempt: mapAttempt(row), exam: mapExam(exam), questions, answers: byQuestion };
  },

  /** Attempts of an exam, newest first (open ones included). */
  async listAttempts(db: SqlDatabase, examId: ID): Promise<Attempt[]> {
    const rows = await db.getAllAsync<AttemptRow>(`${SELECT_ATTEMPT} WHERE t.exam_id = ? ORDER BY t.started_at DESC`, [examId]);
    return rows.map(mapAttempt);
  },

  /** Unsubmitted attempts across all exams, newest first, for "resume". */
  async listOpenAttempts(db: SqlDatabase, opts: { courseId?: ID } = {}): Promise<OpenAttempt[]> {
    const params: SqlValue[] = [];
    let course = '';
    if (opts.courseId) {
      course = 'AND e.course_id = ?';
      params.push(opts.courseId);
    }
    const rows = await db.getAllAsync<AttemptRow & { exam_title: string; question_count: number; answered_count: number }>(
      `SELECT t.*, e.title AS exam_title,
         (SELECT COUNT(*) FROM questions q WHERE q.exam_id = t.exam_id) AS question_count,
         (SELECT COUNT(*) FROM attempt_answers a WHERE a.attempt_id = t.id AND a.response IS NOT NULL) AS answered_count
       FROM exam_attempts t JOIN practice_exams e ON e.id = t.exam_id
       WHERE t.submitted_at IS NULL ${course} ORDER BY t.started_at DESC`,
      params,
    );
    return rows.map((r) => ({ ...mapAttempt(r), examTitle: r.exam_title, questionCount: r.question_count, answeredCount: r.answered_count }));
  },

  /** Saves (or clears, with null) a response. Clears any earlier grade of that answer. */
  async saveAnswer(db: SqlDatabase, attemptId: ID, questionId: ID, response: string | null, now = Date.now()): Promise<void> {
    const attempt = await db.getFirstAsync<{ submitted_at: number | null }>('SELECT submitted_at FROM exam_attempts WHERE id = ?', [attemptId]);
    if (!attempt) throw new Error('This attempt no longer exists');
    if (attempt.submitted_at != null) throw new Error('This attempt has already been submitted');
    const value = response != null && response.trim() ? response : null;
    await db.runAsync(
      `INSERT INTO attempt_answers (id, attempt_id, question_id, response, is_correct, points_awarded, grader, feedback, updated_at)
       VALUES (?, ?, ?, ?, NULL, NULL, NULL, '', ?)
       ON CONFLICT(attempt_id, question_id) DO UPDATE SET
         response = excluded.response, is_correct = NULL, points_awarded = NULL, grader = NULL, feedback = '',
         updated_at = excluded.updated_at`,
      [createId(now), attemptId, questionId, value, now],
    );
  },

  /** Stores a grade for one answer of an open attempt (practice mode "Check"). */
  async checkAnswer(db: SqlDatabase, attemptId: ID, questionId: ID, now = Date.now()) {
    const q = await practiceRepo.getQuestion(db, questionId);
    if (!q) throw new Error('This question no longer exists');
    const a = await db.getFirstAsync<AnswerRow>('SELECT * FROM attempt_answers WHERE attempt_id = ? AND question_id = ?', [attemptId, questionId]);
    const grade = gradeAnswer(q.key, q.points, a?.response ?? null);
    await upsertGrade(db, attemptId, { questionId, points: grade.points, isCorrect: grade.isCorrect, feedback: grade.feedback, grader: grade.needsReview ? null : 'auto' }, now);
    return grade;
  },

  /**
   * Submits an attempt: grades every question deterministically (unanswered
   * ones earn 0), stores the score and the time taken (capped at the limit).
   * Answers that need AI or manual grading keep null points.
   */
  async submitAttempt(db: SqlDatabase, attemptId: ID, now = Date.now()): Promise<{ score: number; maxScore: number; pending: number }> {
    const detail = await practiceRepo.getAttempt(db, attemptId);
    if (!detail) throw new Error('This attempt no longer exists');
    if (detail.attempt.submittedAt != null) throw new Error('This attempt has already been submitted');
    const { attempt, questions, answers } = detail;
    let pending = 0;
    const elapsed = Math.max(0, Math.round((now - attempt.startedAt) / 1000));
    const duration = attempt.timeLimitMinutes != null ? Math.min(elapsed, attempt.timeLimitMinutes * 60) : elapsed;
    await db.transaction(async () => {
      for (const q of questions) {
        const existing = answers[q.id];
        // Keep a grade already given by AI or by hand (not possible before submit today, but safe).
        if (existing && (existing.grader === 'ai' || existing.grader === 'manual')) continue;
        const grade = gradeAnswer(q.key, q.points, existing?.response ?? null);
        if (grade.needsReview) pending++;
        await upsertGrade(
          db,
          attemptId,
          { questionId: q.id, points: grade.points, isCorrect: grade.isCorrect, feedback: grade.feedback, grader: grade.needsReview ? null : 'auto' },
          now,
        );
      }
      await db.runAsync('UPDATE exam_attempts SET submitted_at = ?, duration_seconds = ? WHERE id = ?', [now, duration, attemptId]);
      await recompute(db, attemptId);
      await recordExamEvidence(db, attemptId);
    });
    const row = await db.getFirstAsync<{ score: number; max_score: number }>('SELECT score, max_score FROM exam_attempts WHERE id = ?', [attemptId]);
    return { score: row?.score ?? 0, maxScore: row?.max_score ?? 0, pending };
  },

  /** Stores grades from AI or a person; points are clamped to each question's maximum. */
  async applyGrades(db: SqlDatabase, attemptId: ID, grades: GradeUpdate[], now = Date.now()): Promise<void> {
    const questions = await db.getAllAsync<{ id: string; points: number }>(
      'SELECT q.id, q.points FROM questions q JOIN exam_attempts t ON t.exam_id = q.exam_id WHERE t.id = ?',
      [attemptId],
    );
    const max = new Map(questions.map((q) => [q.id, q.points]));
    await db.transaction(async () => {
      for (const g of grades) {
        const m = max.get(g.questionId);
        if (m == null) continue;
        await upsertGrade(db, attemptId, { ...g, points: g.points == null ? null : clampPoints(g.points, m) }, now);
      }
      await recompute(db, attemptId);
      await recordExamEvidence(db, attemptId);
    });
  },

  /** Manual override of one answer. */
  async overrideAnswer(
    db: SqlDatabase,
    attemptId: ID,
    questionId: ID,
    grade: { points: number; isCorrect: boolean; feedback?: string },
    now = Date.now(),
  ): Promise<void> {
    const existing = await db.getFirstAsync<{ feedback: string }>(
      'SELECT feedback FROM attempt_answers WHERE attempt_id = ? AND question_id = ?',
      [attemptId, questionId],
    );
    await practiceRepo.applyGrades(
      db,
      attemptId,
      [{ questionId, points: grade.points, isCorrect: grade.isCorrect, feedback: grade.feedback ?? existing?.feedback ?? '', grader: 'manual' }],
      now,
    );
  },

  async removeAttempt(db: SqlDatabase, attemptId: ID): Promise<void> {
    await db.runAsync('DELETE FROM exam_attempts WHERE id = ?', [attemptId]);
  },

  // ---- Insight -------------------------------------------------------------
  /**
   * Accuracy per topic over graded answers of submitted attempts, weakest
   * first. Accuracy is points earned over points possible, so partial credit
   * counts. Questions without a topic are left out.
   */
  async weakTopics(db: SqlDatabase, opts: { courseId?: ID; since?: number; minAnswers?: number } = {}): Promise<WeakTopic[]> {
    const where = ['t.submitted_at IS NOT NULL', 'a.points_awarded IS NOT NULL'];
    const params: SqlValue[] = [];
    if (opts.courseId) {
      where.push('e.course_id = ?');
      params.push(opts.courseId);
    }
    if (opts.since != null) {
      where.push('t.submitted_at >= ?');
      params.push(opts.since);
    }
    const rows = await db.getAllAsync<{
      k: string | null;
      label: string;
      answered: number;
      correct: number;
      earned: number | null;
      possible: number | null;
      last_at: number;
    }>(
      `SELECT LOWER(COALESCE(NULLIF(TRIM(q.topic), ''), tp.name)) AS k,
              MIN(COALESCE(NULLIF(TRIM(q.topic), ''), tp.name)) AS label,
              COUNT(*) AS answered,
              SUM(CASE WHEN a.is_correct = 1 THEN 1 ELSE 0 END) AS correct,
              SUM(a.points_awarded) AS earned,
              SUM(q.points) AS possible,
              MAX(t.submitted_at) AS last_at
       FROM attempt_answers a
       JOIN exam_attempts t ON t.id = a.attempt_id
       JOIN questions q ON q.id = a.question_id
       JOIN practice_exams e ON e.id = t.exam_id
       LEFT JOIN topics tp ON tp.id = q.topic_id
       WHERE ${where.join(' AND ')}
       GROUP BY k HAVING k IS NOT NULL`,
      params,
    );
    const min = opts.minAnswers ?? 1;
    return rows
      .filter((r) => r.answered >= min)
      .map((r) => {
        const possible = r.possible ?? 0;
        const earned = Math.round((r.earned ?? 0) * 100) / 100;
        return {
          topic: r.label,
          answered: r.answered,
          correct: r.correct,
          earned,
          possible,
          accuracy: possible > 0 ? Math.min(1, earned / possible) : 0,
          lastAt: r.last_at,
        };
      })
      .sort((a, b) => a.accuracy - b.accuracy || b.answered - a.answered || a.topic.localeCompare(b.topic));
  },
};
