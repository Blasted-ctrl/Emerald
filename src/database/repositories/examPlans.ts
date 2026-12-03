import type { ID } from '@/types/models';

import type { SqlDatabase } from '../types';

/**
 * What the student knows about a real exam beyond its date (exam_plans) and
 * what it covers (exam_topics). Requirements are facts from the syllabus or
 * the professor, kept apart from Emerald's recommendations.
 */

export const REQUIREMENT_SOURCES = ['syllabus', 'professor', 'other'] as const;
export type RequirementSource = (typeof REQUIREMENT_SOURCES)[number];
export const REQUIREMENT_SOURCE_LABELS: Record<RequirementSource, string> = { syllabus: 'Syllabus', professor: 'Professor', other: 'Other source' };

export type Requirement = { text: string; source: RequirementSource };

export type ExamPlan = {
  examId: ID;
  /** The student's own goal, in their words. Never a prediction. */
  target: string;
  hoursPerWeek: number | null;
  requirements: Requirement[];
  /** Documents to study from. */
  sources: ID[];
  updatedAt: number | null;
};

export type ExamPlanInput = Omit<ExamPlan, 'examId' | 'updatedAt'>;

export type ScopeRow = { topicId: ID; importance: 1 | 2 | 3 };

export const MAX_REQUIREMENTS = 30;

export function validatePlan(input: ExamPlanInput): string | null {
  if (input.target.length > 200) return 'Keep the target under 200 characters';
  if (input.hoursPerWeek != null && !(input.hoursPerWeek >= 0 && input.hoursPerWeek <= 100)) return 'Hours per week must be 0 to 100';
  if (input.requirements.length > MAX_REQUIREMENTS) return `At most ${MAX_REQUIREMENTS} requirements`;
  if (input.requirements.some((r) => !r.text.trim())) return 'Remove the empty requirement';
  if (input.requirements.some((r) => r.text.length > 300)) return 'Keep each requirement under 300 characters';
  if (input.requirements.some((r) => !REQUIREMENT_SOURCES.includes(r.source))) return 'Unknown requirement source';
  return null;
}

/** Splits text into requirements, one per line; bullets and numbering are removed. */
export function parseRequirementLines(text: string, source: RequirementSource): Requirement[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .map((t) => ({ text: t.slice(0, 300), source }));
}

function parseList<T>(raw: string | null, ok: (v: unknown) => v is T): T[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter(ok) : [];
  } catch {
    return [];
  }
}

const isRequirement = (v: unknown): v is Requirement =>
  !!v && typeof v === 'object' && typeof (v as Requirement).text === 'string' && REQUIREMENT_SOURCES.includes((v as Requirement).source);
const isString = (v: unknown): v is string => typeof v === 'string';

export const examPlansRepo = {
  async get(db: SqlDatabase, examId: ID): Promise<ExamPlan> {
    const r = await db.getFirstAsync<{ target: string; hours_per_week: number | null; requirements: string | null; sources: string | null; updated_at: number }>(
      'SELECT target, hours_per_week, requirements, sources, updated_at FROM exam_plans WHERE exam_id = ?',
      [examId],
    );
    if (!r) return { examId, target: '', hoursPerWeek: null, requirements: [], sources: [], updatedAt: null };
    return {
      examId,
      target: r.target,
      hoursPerWeek: r.hours_per_week,
      requirements: parseList(r.requirements, isRequirement),
      sources: parseList(r.sources, isString),
      updatedAt: r.updated_at,
    };
  },

  async save(db: SqlDatabase, examId: ID, input: ExamPlanInput, now = Date.now()): Promise<void> {
    const problem = validatePlan(input);
    if (problem) throw new Error(problem);
    const requirements = input.requirements.map((r) => ({ text: r.text.trim(), source: r.source }));
    await db.runAsync(
      `INSERT INTO exam_plans (exam_id, target, hours_per_week, requirements, sources, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(exam_id) DO UPDATE SET target = excluded.target, hours_per_week = excluded.hours_per_week,
         requirements = excluded.requirements, sources = excluded.sources, updated_at = excluded.updated_at`,
      [
        examId,
        input.target.trim(),
        input.hoursPerWeek,
        requirements.length ? JSON.stringify(requirements) : null,
        input.sources.length ? JSON.stringify([...new Set(input.sources)]) : null,
        now,
      ],
    );
  },

  /** Adds requirements to an exam's plan without duplicating ones already there (case-insensitive). */
  async addRequirements(db: SqlDatabase, examId: ID, add: Requirement[], now = Date.now()): Promise<number> {
    const plan = await examPlansRepo.get(db, examId);
    const seen = new Set(plan.requirements.map((r) => r.text.trim().toLowerCase()));
    const fresh = add.filter((r) => {
      const k = r.text.trim().toLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (!fresh.length) return 0;
    await examPlansRepo.save(db, examId, { ...plan, requirements: [...plan.requirements, ...fresh].slice(0, MAX_REQUIREMENTS) }, now);
    return fresh.length;
  },

  async listScope(db: SqlDatabase, examId: ID): Promise<ScopeRow[]> {
    const rows = await db.getAllAsync<{ topic_id: string; importance: number }>('SELECT topic_id, importance FROM exam_topics WHERE exam_id = ?', [examId]);
    return rows.map((r) => ({ topicId: r.topic_id, importance: (r.importance === 1 || r.importance === 3 ? r.importance : 2) as 1 | 2 | 3 }));
  },

  /** Replaces the exam's scope. An empty list means "the whole course". */
  async setScope(db: SqlDatabase, examId: ID, rows: readonly ScopeRow[]): Promise<void> {
    await db.transaction(async () => {
      await db.runAsync('DELETE FROM exam_topics WHERE exam_id = ?', [examId]);
      for (const r of rows) {
        await db.runAsync('INSERT OR REPLACE INTO exam_topics (exam_id, topic_id, importance) VALUES (?, ?, ?)', [examId, r.topicId, r.importance]);
      }
    });
  },
};
