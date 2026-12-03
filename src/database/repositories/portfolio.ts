import { LEVEL_LABELS } from '@/features/knowledge/model/types';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

export const PORTFOLIO_KINDS = ['solution', 'derivation', 'simulation', 'project', 'explanation', 'exam', 'breakthrough', 'research', 'mastered', 'other'] as const;
export type PortfolioKind = (typeof PORTFOLIO_KINDS)[number];

export const PORTFOLIO_KIND_LABELS: Record<PortfolioKind, string> = {
  solution: 'Hard solution',
  derivation: 'Derivation',
  simulation: 'Simulation',
  project: 'Project',
  explanation: 'Explanation',
  exam: 'Exam',
  breakthrough: 'Breakthrough',
  research: 'Research',
  mastered: 'Mastered topic',
  other: 'Other',
};

export type PortfolioEntry = {
  id: string;
  kind: PortfolioKind;
  title: string;
  body: string;
  collection: string;
  courseId: string | null;
  conceptId: string | null;
  sourceKind: string | null;
  sourceId: string | null;
  occurredAt: number;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  courseName: string | null;
  courseColor: string | null;
};

export type PortfolioInput = {
  kind: PortfolioKind;
  title: string;
  body: string;
  collection: string;
  courseId: string | null;
  conceptId: string | null;
  occurredAt: number;
  sourceKind?: string | null;
  sourceId?: string | null;
};

type Row = {
  id: string;
  kind: string;
  title: string;
  body: string;
  collection: string;
  course_id: string | null;
  concept_id: string | null;
  source_kind: string | null;
  source_id: string | null;
  occurred_at: number;
  pinned: number;
  created_at: number;
  updated_at: number;
  c_name: string | null;
  c_color: string | null;
};

const map = (r: Row): PortfolioEntry => ({
  id: r.id,
  kind: (PORTFOLIO_KINDS as readonly string[]).includes(r.kind) ? (r.kind as PortfolioKind) : 'other',
  title: r.title,
  body: r.body,
  collection: r.collection,
  courseId: r.course_id,
  conceptId: r.concept_id,
  sourceKind: r.source_kind,
  sourceId: r.source_id,
  occurredAt: r.occurred_at,
  pinned: r.pinned === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  courseName: r.c_name,
  courseColor: r.c_color,
});

export function validatePortfolio(input: Pick<PortfolioInput, 'title' | 'kind' | 'occurredAt'>): string | null {
  if (!input.title.trim()) return 'Give it a title';
  if (!(PORTFOLIO_KINDS as readonly string[]).includes(input.kind)) return 'Unknown kind';
  if (!Number.isFinite(input.occurredAt)) return 'Pick a date';
  return null;
}

const SELECT = 'SELECT p.*, c.name AS c_name, c.color AS c_color FROM portfolio_entries p LEFT JOIN courses c ON c.id = p.course_id';

/**
 * A moment worth keeping, read from records that already exist. Shown in
 * the timeline until the student keeps it (as an entry) or it is not wanted.
 */
export type Milestone = {
  key: string;
  sourceKind: 'mistake' | 'exam_attempt' | 'concept' | 'achievement' | 'lab_experiment';
  sourceId: string;
  kind: PortfolioKind;
  title: string;
  detail: string;
  occurredAt: number;
  courseId: string | null;
  conceptId: string | null;
};

/** Exam attempts at or above this share of the marks count as a milestone. */
export const STRONG_EXAM_SHARE = 0.85;

export const portfolioRepo = {
  async list(db: SqlDatabase, filter: { kind?: PortfolioKind | null; collection?: string | null } = {}): Promise<PortfolioEntry[]> {
    const where: string[] = [];
    const params: string[] = [];
    if (filter.kind) {
      where.push('p.kind = ?');
      params.push(filter.kind);
    }
    if (filter.collection) {
      where.push('p.collection = ?');
      params.push(filter.collection);
    }
    const rows = await db.getAllAsync<Row>(`${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY p.pinned DESC, p.occurred_at DESC`, params);
    return rows.map(map);
  },

  async get(db: SqlDatabase, id: string): Promise<PortfolioEntry | null> {
    const row = await db.getFirstAsync<Row>(`${SELECT} WHERE p.id = ?`, [id]);
    return row ? map(row) : null;
  },

  async collections(db: SqlDatabase): Promise<string[]> {
    const rows = await db.getAllAsync<{ collection: string }>(
      "SELECT DISTINCT collection FROM portfolio_entries WHERE collection != '' ORDER BY collection COLLATE NOCASE",
    );
    return rows.map((r) => r.collection);
  },

  async create(db: SqlDatabase, input: PortfolioInput, now = Date.now()): Promise<string> {
    const problem = validatePortfolio(input);
    if (problem) throw new Error(problem);
    if (input.sourceId) {
      const existing = await db.getFirstAsync<{ id: string }>('SELECT id FROM portfolio_entries WHERE source_kind = ? AND source_id = ?', [input.sourceKind ?? null, input.sourceId]);
      if (existing) return existing.id;
    }
    const id = createId(now);
    await db.runAsync(
      `INSERT INTO portfolio_entries (id, kind, title, body, collection, course_id, concept_id, source_kind, source_id, occurred_at, pinned, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [
        id,
        input.kind,
        input.title.trim(),
        input.body.trim(),
        input.collection.trim(),
        input.courseId,
        input.conceptId,
        input.sourceKind ?? null,
        input.sourceId ?? null,
        input.occurredAt,
        now,
        now,
      ],
    );
    return id;
  },

  async update(db: SqlDatabase, id: string, input: PortfolioInput, now = Date.now()): Promise<void> {
    const problem = validatePortfolio(input);
    if (problem) throw new Error(problem);
    await db.runAsync(
      'UPDATE portfolio_entries SET kind = ?, title = ?, body = ?, collection = ?, course_id = ?, concept_id = ?, occurred_at = ?, updated_at = ? WHERE id = ?',
      [input.kind, input.title.trim(), input.body.trim(), input.collection.trim(), input.courseId, input.conceptId, input.occurredAt, now, id],
    );
  },

  async setPinned(db: SqlDatabase, id: string, pinned: boolean): Promise<void> {
    await db.runAsync('UPDATE portfolio_entries SET pinned = ? WHERE id = ?', [pinned ? 1 : 0, id]);
  },

  async remove(db: SqlDatabase, id: string): Promise<void> {
    await db.runAsync('DELETE FROM portfolio_entries WHERE id = ?', [id]);
  },

  /**
   * Milestones from existing records that are not in the portfolio yet:
   * resolved mistakes, strong exam attempts, concepts at Proficient or
   * Mastered, unlocked achievements and saved Lab experiments.
   */
  async milestones(db: SqlDatabase, achievements: ReadonlyMap<string, { title: string; description?: string }>): Promise<Milestone[]> {
    const kept = new Set(
      (await db.getAllAsync<{ k: string }>("SELECT source_kind || ':' || source_id AS k FROM portfolio_entries WHERE source_id IS NOT NULL")).map((r) => r.k),
    );
    const out: Milestone[] = [];

    const mistakes = await db.getAllAsync<{ id: string; problem: string; resolved_at: number; course_id: string | null; concept_id: string | null }>(
      `SELECT m.id, m.problem, m.resolved_at, m.course_id,
              (SELECT mc.concept_id FROM mistake_concepts mc WHERE mc.mistake_id = m.id LIMIT 1) AS concept_id
       FROM mistakes m WHERE m.resolved_at IS NOT NULL`,
    );
    for (const m of mistakes) {
      out.push({
        key: `mistake:${m.id}`,
        sourceKind: 'mistake',
        sourceId: m.id,
        kind: 'breakthrough',
        title: 'Resolved a mistake',
        detail: m.problem,
        occurredAt: m.resolved_at,
        courseId: m.course_id,
        conceptId: m.concept_id,
      });
    }

    const attempts = await db.getAllAsync<{ id: string; title: string; score: number; max_score: number; submitted_at: number; course_id: string | null }>(
      `SELECT a.id, e.title, a.score, a.max_score, a.submitted_at, e.course_id
       FROM exam_attempts a JOIN practice_exams e ON e.id = a.exam_id
       WHERE a.submitted_at IS NOT NULL AND a.max_score > 0 AND a.score >= a.max_score * ?`,
      [STRONG_EXAM_SHARE],
    );
    for (const a of attempts) {
      out.push({
        key: `exam_attempt:${a.id}`,
        sourceKind: 'exam_attempt',
        sourceId: a.id,
        kind: 'exam',
        title: `${Math.round((a.score / a.max_score) * 100)}% on ${a.title}`,
        detail: `${a.score} of ${a.max_score} marks`,
        occurredAt: a.submitted_at,
        courseId: a.course_id,
        conceptId: null,
      });
    }

    const concepts = await db.getAllAsync<{ id: string; name: string; level: string; last_evidence_at: number | null; course_id: string | null }>(
      `SELECT k.id, k.name, mc.level, mc.last_evidence_at, k.course_id
       FROM mastery_cache mc JOIN concepts k ON k.id = mc.concept_id
       WHERE mc.level IN ('proficient', 'mastered') AND mc.last_evidence_at IS NOT NULL`,
    );
    for (const c of concepts) {
      const label = LEVEL_LABELS[c.level as keyof typeof LEVEL_LABELS] ?? c.level;
      out.push({
        key: `concept:${c.id}`,
        sourceKind: 'concept',
        sourceId: c.id,
        kind: 'mastered',
        title: `${c.name}: ${label}`,
        detail: `Reached ${label} on the evidence so far`,
        occurredAt: c.last_evidence_at!,
        courseId: c.course_id,
        conceptId: c.id,
      });
    }

    const unlocks = await db.getAllAsync<{ id: string; unlocked_at: number }>('SELECT id, unlocked_at FROM achievement_unlocks');
    for (const u of unlocks) {
      const a = achievements.get(u.id);
      if (!a) continue;
      out.push({ key: `achievement:${u.id}`, sourceKind: 'achievement', sourceId: u.id, kind: 'other', title: a.title, detail: a.description ? `Achievement: ${a.description.charAt(0).toLowerCase()}${a.description.slice(1)}` : 'Achievement', occurredAt: u.unlocked_at, courseId: null, conceptId: null });
    }

    const lab = await db.getAllAsync<{ id: string; title: string; created_at: number }>('SELECT id, title, created_at FROM lab_experiments');
    for (const l of lab) {
      out.push({
        key: `lab_experiment:${l.id}`,
        sourceKind: 'lab_experiment',
        sourceId: l.id,
        kind: 'simulation',
        title: l.title,
        detail: 'Saved Lab experiment',
        occurredAt: l.created_at,
        courseId: null,
        conceptId: null,
      });
    }

    return out.filter((m) => !kept.has(m.key)).sort((a, b) => b.occurredAt - a.occurredAt);
  },
};
