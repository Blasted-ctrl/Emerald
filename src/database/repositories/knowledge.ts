import {
  EDGE_TYPES,
  ERROR_TYPES,
  EVIDENCE_KINDS,
  MISTAKE_STATUSES,
  SOURCE_KINDS,
  allowedTransitions,
  createsPrerequisiteCycle,
  edgeProblem,
  findResolvingEvidence,
  mistakeProblem,
  normalizeEdge,
  type EdgeOrigin,
  type EdgeStatus,
  type EdgeType,
  type ErrorType,
  type Evidence,
  type EvidenceKind,
  type Level,
  type MistakeStatus,
} from '@/features/knowledge/model';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase, SqlValue } from '../types';
import { recordExamEvidence, recordFlashcardEvidence } from './learningEvidence';

/**
 * Concepts, typed connections, learning evidence, the mistake journal and the
 * derived mastery cache. Rules live in features/knowledge/model; this file
 * only stores and validates.
 */

export type Concept = {
  id: ID;
  courseId: ID | null;
  topicId: ID | null;
  name: string;
  description: string;
  domain: string;
  createdAt: number;
  updatedAt: number;
  courseName: string | null;
  courseColor: string | null;
  topicName: string | null;
};

export type ConceptInput = { name: string; description: string; domain: string; courseId: ID | null; topicId: ID | null };

export type ConceptEdge = {
  id: ID;
  fromId: ID;
  toId: ID;
  type: EdgeType;
  explanation: string;
  evidence: string;
  confidence: number;
  origin: EdgeOrigin;
  status: EdgeStatus;
  references: string[];
  createdAt: number;
  updatedAt: number;
};

export type EdgeInput = {
  fromId: ID;
  toId: ID;
  type: EdgeType;
  explanation: string;
  evidence?: string;
  confidence: number;
  references?: string[];
  origin?: EdgeOrigin;
  status?: EdgeStatus;
};

export type EvidenceInput = Omit<Evidence, 'id' | 'sourceId' | 'notes'> & { sourceId?: string | null; notes?: string };

export type Reassessment = {
  at: number;
  outcome: number;
  independent: boolean;
  hintsUsed: number;
  confidence: number | null;
  evidenceIds: ID[];
};

export type Mistake = {
  id: ID;
  courseId: ID | null;
  problem: string;
  attempt: string;
  incorrectStep: string;
  correctReasoning: string;
  suspectedCause: string;
  errorType: ErrorType;
  errorTypeOrigin: EdgeOrigin;
  status: MistakeStatus;
  sources: string[];
  sourceKind: string | null;
  sourceId: string | null;
  occurredAt: number;
  nextReviewAt: number | null;
  reassessments: Reassessment[];
  resolvedAt: number | null;
  resolutionEvidenceId: ID | null;
  createdAt: number;
  updatedAt: number;
  conceptIds: ID[];
  courseName: string | null;
  courseColor: string | null;
};

export type MistakeInput = {
  problem: string;
  attempt: string;
  incorrectStep: string;
  correctReasoning: string;
  suspectedCause: string;
  errorType: ErrorType;
  courseId: ID | null;
  conceptIds: ID[];
  sources: string[];
  occurredAt: number;
  nextReviewAt: number | null;
  sourceKind?: string | null;
  sourceId?: string | null;
};

export type MasteryCacheRow = {
  conceptId: ID;
  level: Level;
  pKnown: number | null;
  uncertainty: number;
  evidenceCount: number;
  lastEvidenceAt: number | null;
  reason: string;
  modelVersion: number;
  computedAt: number;
};

// ---- Row mapping -------------------------------------------------------------

type ConceptRow = {
  id: string;
  course_id: string | null;
  topic_id: string | null;
  name: string;
  description: string;
  domain: string;
  created_at: number;
  updated_at: number;
  course_name: string | null;
  course_color: string | null;
  topic_name: string | null;
};

type EdgeRow = {
  id: string;
  from_id: string;
  to_id: string;
  type: string;
  explanation: string;
  evidence: string;
  confidence: number;
  origin: string;
  status: string;
  references_json: string | null;
  created_at: number;
  updated_at: number;
};

type EvidenceRow = {
  id: string;
  concept_id: string;
  source_kind: string;
  source_id: string | null;
  occurred_at: number;
  outcome: number;
  independent: number;
  hints_used: number;
  kind: string;
  difficulty: number | null;
  confidence: number | null;
  delay_days: number | null;
  notes: string;
};

type MistakeRow = {
  id: string;
  course_id: string | null;
  problem: string;
  attempt: string;
  incorrect_step: string;
  correct_reasoning: string;
  suspected_cause: string;
  error_type: string;
  error_type_origin: string;
  status: string;
  sources: string | null;
  source_kind: string | null;
  source_id: string | null;
  occurred_at: number;
  next_review_at: number | null;
  reassessments: string | null;
  resolved_at: number | null;
  resolution_evidence_id: string | null;
  created_at: number;
  updated_at: number;
  concept_ids: string | null;
  course_name: string | null;
  course_color: string | null;
};

function parseList<T>(raw: string | null, valid: (v: unknown) => v is T): T[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter(valid) : [];
  } catch {
    return [];
  }
}
const isString = (v: unknown): v is string => typeof v === 'string';
const isReassessment = (v: unknown): v is Reassessment =>
  typeof v === 'object' && v != null && typeof (v as Reassessment).at === 'number' && typeof (v as Reassessment).outcome === 'number';

const oneOf = <T extends string>(list: readonly T[], v: string, fallback: T): T => ((list as readonly string[]).includes(v) ? (v as T) : fallback);

const mapConcept = (r: ConceptRow): Concept => ({
  id: r.id,
  courseId: r.course_id,
  topicId: r.topic_id,
  name: r.name,
  description: r.description,
  domain: r.domain,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  courseName: r.course_name,
  courseColor: r.course_color,
  topicName: r.topic_name,
});

const mapEdge = (r: EdgeRow): ConceptEdge => ({
  id: r.id,
  fromId: r.from_id,
  toId: r.to_id,
  type: oneOf(EDGE_TYPES, r.type, 'prerequisite_of'),
  explanation: r.explanation,
  evidence: r.evidence,
  confidence: r.confidence,
  origin: oneOf(['user', 'ai', 'system'] as const, r.origin, 'user'),
  status: oneOf(['suggested', 'accepted', 'rejected'] as const, r.status, 'suggested'),
  references: parseList(r.references_json, isString),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const mapEvidence = (r: EvidenceRow): Evidence => ({
  id: r.id,
  conceptId: r.concept_id,
  sourceKind: oneOf(SOURCE_KINDS, r.source_kind, 'manual'),
  sourceId: r.source_id,
  occurredAt: r.occurred_at,
  outcome: r.outcome,
  independent: r.independent === 1,
  hintsUsed: r.hints_used,
  kind: oneOf(EVIDENCE_KINDS, r.kind, 'recall'),
  difficulty: r.difficulty,
  confidence: r.confidence,
  delayDays: r.delay_days,
  notes: r.notes,
});

const mapMistake = (r: MistakeRow): Mistake => ({
  id: r.id,
  courseId: r.course_id,
  problem: r.problem,
  attempt: r.attempt,
  incorrectStep: r.incorrect_step,
  correctReasoning: r.correct_reasoning,
  suspectedCause: r.suspected_cause,
  errorType: oneOf(ERROR_TYPES, r.error_type, 'unclassified'),
  errorTypeOrigin: oneOf(['user', 'ai', 'system'] as const, r.error_type_origin, 'user'),
  status: oneOf(MISTAKE_STATUSES, r.status, 'suspected'),
  sources: parseList(r.sources, isString),
  sourceKind: r.source_kind,
  sourceId: r.source_id,
  occurredAt: r.occurred_at,
  nextReviewAt: r.next_review_at,
  reassessments: parseList(r.reassessments, isReassessment),
  resolvedAt: r.resolved_at,
  resolutionEvidenceId: r.resolution_evidence_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  conceptIds: r.concept_ids ? r.concept_ids.split(',').filter(Boolean).sort() : [],
  courseName: r.course_name,
  courseColor: r.course_color,
});

const SELECT_CONCEPT = `
  SELECT c.*, co.name AS course_name, co.color AS course_color, tp.name AS topic_name
  FROM concepts c LEFT JOIN courses co ON co.id = c.course_id LEFT JOIN topics tp ON tp.id = c.topic_id`;

const SELECT_MISTAKE = `
  SELECT m.*, co.name AS course_name, co.color AS course_color,
    (SELECT GROUP_CONCAT(mc.concept_id) FROM mistake_concepts mc WHERE mc.mistake_id = m.id) AS concept_ids
  FROM mistakes m LEFT JOIN courses co ON co.id = m.course_id`;

// ---- Validation ------------------------------------------------------------

export function validateConcept(input: ConceptInput): string | null {
  const name = input.name.trim();
  if (!name) return 'Give the concept a name';
  if (name.length > 160) return 'Keep the name under 160 characters';
  if (input.description.length > 4000) return 'Keep the description under 4,000 characters';
  if (input.domain.length > 80) return 'Keep the domain under 80 characters';
  return null;
}

export function validateEvidence(input: EvidenceInput): string | null {
  if (!input.conceptId) return 'Choose a concept';
  if (!SOURCE_KINDS.includes(input.sourceKind)) return 'Unknown source';
  if (!EVIDENCE_KINDS.includes(input.kind)) return 'Unknown kind of evidence';
  if (!(input.outcome >= 0 && input.outcome <= 1)) return 'The outcome must be between 0 and 100%';
  if (!Number.isInteger(input.hintsUsed) || input.hintsUsed < 0) return 'Hints must be a whole number';
  if (input.confidence != null && !(Number.isInteger(input.confidence) && input.confidence >= 1 && input.confidence <= 5)) return 'Confidence must be 1 to 5';
  if (input.difficulty != null && !(input.difficulty >= 0 && input.difficulty <= 1)) return 'Difficulty must be between 0 and 1';
  if (!Number.isFinite(input.occurredAt)) return 'Choose when it happened';
  return null;
}

const DAY_MS = 86_400_000;

async function insertEvidence(db: SqlDatabase, input: EvidenceInput, now: number): Promise<ID> {
  const problem = validateEvidence(input);
  if (problem) throw new Error(problem);
  const id = createId(now);
  await db.runAsync(
    `INSERT INTO learning_evidence (id, concept_id, source_kind, source_id, occurred_at, outcome, independent, hints_used, kind, difficulty, confidence, delay_days, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.conceptId,
      input.sourceKind,
      input.sourceId ?? null,
      input.occurredAt,
      input.outcome,
      input.independent ? 1 : 0,
      input.hintsUsed,
      input.kind,
      input.difficulty,
      input.confidence,
      input.delayDays,
      (input.notes ?? '').trim(),
      now,
    ],
  );
  return id;
}

export const knowledgeRepo = {
  // ---- Concepts --------------------------------------------------------------
  async listConcepts(db: SqlDatabase): Promise<Concept[]> {
    const rows = await db.getAllAsync<ConceptRow>(`${SELECT_CONCEPT} ORDER BY co.name IS NULL, co.name COLLATE NOCASE, c.name COLLATE NOCASE`);
    return rows.map(mapConcept);
  },

  async getConcept(db: SqlDatabase, id: ID): Promise<Concept | null> {
    const row = await db.getFirstAsync<ConceptRow>(`${SELECT_CONCEPT} WHERE c.id = ?`, [id]);
    return row ? mapConcept(row) : null;
  },

  async createConcept(db: SqlDatabase, input: ConceptInput, now = Date.now()): Promise<ID> {
    const problem = validateConcept(input);
    if (problem) throw new Error(problem);
    if (input.topicId) {
      const taken = await db.getFirstAsync<{ name: string }>('SELECT name FROM concepts WHERE topic_id = ?', [input.topicId]);
      if (taken) throw new Error(`That topic already has a concept: ${taken.name}`);
    }
    const id = createId(now);
    await db.runAsync(
      'INSERT INTO concepts (id, course_id, topic_id, name, description, domain, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, input.courseId, input.topicId, input.name.trim(), input.description.trim(), input.domain.trim(), now, now],
    );
    return id;
  },

  async updateConcept(db: SqlDatabase, id: ID, input: ConceptInput, now = Date.now()): Promise<void> {
    const problem = validateConcept(input);
    if (problem) throw new Error(problem);
    if (input.topicId) {
      const taken = await db.getFirstAsync<{ name: string }>('SELECT name FROM concepts WHERE topic_id = ? AND id != ?', [input.topicId, id]);
      if (taken) throw new Error(`That topic already has a concept: ${taken.name}`);
    }
    await db.runAsync('UPDATE concepts SET name = ?, description = ?, domain = ?, course_id = ?, topic_id = ?, updated_at = ? WHERE id = ?', [
      input.name.trim(),
      input.description.trim(),
      input.domain.trim(),
      input.courseId,
      input.topicId,
      now,
      id,
    ]);
  },

  /** What deleting a concept removes with it. */
  async conceptImpact(db: SqlDatabase, id: ID): Promise<{ evidence: number; edges: number; mistakes: number }> {
    const row = await db.getFirstAsync<{ evidence: number; edges: number; mistakes: number }>(
      `SELECT (SELECT COUNT(*) FROM learning_evidence WHERE concept_id = ?1) AS evidence,
              (SELECT COUNT(*) FROM concept_edges WHERE from_id = ?1 OR to_id = ?1) AS edges,
              (SELECT COUNT(*) FROM mistake_concepts WHERE concept_id = ?1) AS mistakes`,
      [id],
    );
    return row ?? { evidence: 0, edges: 0, mistakes: 0 };
  },

  /** Deletes the concept with its evidence and connections; mistakes stay, unlinked. */
  async removeConcept(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM concepts WHERE id = ?', [id]);
  },

  /** One concept per topic of the course that does not have one yet. Returns how many were created. */
  async createFromTopics(db: SqlDatabase, courseId: ID, now = Date.now()): Promise<number> {
    const topics = await db.getAllAsync<{ id: string; name: string }>(
      `SELECT t.id, t.name FROM topics t WHERE t.course_id = ? AND NOT EXISTS (SELECT 1 FROM concepts c WHERE c.topic_id = t.id)
       ORDER BY t.sort_order, t.created_at`,
      [courseId],
    );
    await db.transaction(async () => {
      for (const [i, t] of topics.entries()) {
        await db.runAsync(
          'INSERT INTO concepts (id, course_id, topic_id, name, description, domain, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [createId(now + i), courseId, t.id, t.name.trim() || 'Untitled topic', '', '', now + i, now + i],
        );
      }
    });
    return topics.length;
  },

  /** Topics of each course without a concept, for the "create from topics" action. */
  async topicsWithoutConcepts(db: SqlDatabase): Promise<{ courseId: ID; courseName: string; courseColor: string; count: number }[]> {
    const rows = await db.getAllAsync<{ course_id: string; course_name: string; course_color: string; n: number }>(
      `SELECT t.course_id, co.name AS course_name, co.color AS course_color, COUNT(*) AS n
       FROM topics t JOIN courses co ON co.id = t.course_id
       WHERE co.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM concepts c WHERE c.topic_id = t.id)
       GROUP BY t.course_id ORDER BY co.name COLLATE NOCASE`,
    );
    return rows.map((r) => ({ courseId: r.course_id, courseName: r.course_name, courseColor: r.course_color, count: r.n }));
  },

  /**
   * Exposure per concept: linked flashcards (whether studied or not) and
   * assignments on the concept's topic. Exposure is not evidence.
   */
  async exposureCounts(db: SqlDatabase): Promise<Map<ID, number>> {
    const rows = await db.getAllAsync<{ id: string; n: number }>(
      `SELECT c.id, COUNT(*) AS n
       FROM concepts c LEFT JOIN topics ctp ON ctp.id = c.topic_id
       JOIN (SELECT f.id, f.topic_id, LOWER(TRIM(f.topic)) AS tname, d.course_id
             FROM flashcards f JOIN flashcard_decks d ON d.id = f.deck_id) x
         ON (c.topic_id IS NOT NULL AND x.topic_id = c.topic_id)
         OR (x.tname IS NOT NULL AND x.tname != '' AND (x.tname = LOWER(TRIM(c.name)) OR x.tname = LOWER(TRIM(ctp.name)))
             AND (c.course_id IS NULL OR x.course_id IS NULL OR c.course_id = x.course_id))
       GROUP BY c.id
       UNION ALL
       SELECT c.id, COUNT(*) FROM concepts c JOIN assignments a ON a.topic_id = c.topic_id
       WHERE c.topic_id IS NOT NULL GROUP BY c.id`,
    );
    const out = new Map<ID, number>();
    for (const r of rows) out.set(r.id, (out.get(r.id) ?? 0) + r.n);
    return out;
  },

  // ---- Connections -----------------------------------------------------------
  async listEdges(db: SqlDatabase, opts: { conceptId?: ID } = {}): Promise<ConceptEdge[]> {
    const rows = opts.conceptId
      ? await db.getAllAsync<EdgeRow>('SELECT * FROM concept_edges WHERE from_id = ?1 OR to_id = ?1 ORDER BY type, created_at', [opts.conceptId])
      : await db.getAllAsync<EdgeRow>('SELECT * FROM concept_edges ORDER BY created_at');
    return rows.map(mapEdge);
  },

  async addEdge(db: SqlDatabase, raw: EdgeInput, now = Date.now()): Promise<ID> {
    const input = normalizeEdge(raw);
    const problem = edgeProblem({ ...input, explanation: input.explanation });
    if (problem) throw new Error(problem);
    if (!EDGE_TYPES.includes(input.type)) throw new Error('Unknown connection type');
    const exists = await db.getFirstAsync('SELECT 1 FROM concept_edges WHERE from_id = ? AND to_id = ? AND type = ?', [input.fromId, input.toId, input.type]);
    if (exists) throw new Error('This connection already exists');
    if (input.type === 'prerequisite_of') {
      const prereqs = await db.getAllAsync<{ from_id: string; to_id: string }>(
        "SELECT from_id, to_id FROM concept_edges WHERE type = 'prerequisite_of' AND status != 'rejected'",
      );
      if (createsPrerequisiteCycle(prereqs.map((e) => ({ fromId: e.from_id, toId: e.to_id })), input.fromId, input.toId)) {
        throw new Error('That would make a loop of prerequisites');
      }
    }
    const id = createId(now);
    await db.runAsync(
      `INSERT INTO concept_edges (id, from_id, to_id, type, explanation, evidence, confidence, origin, status, references_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.fromId,
        input.toId,
        input.type,
        input.explanation.trim(),
        (input.evidence ?? '').trim(),
        input.confidence,
        input.origin ?? 'user',
        input.status ?? ((input.origin ?? 'user') === 'user' ? 'accepted' : 'suggested'),
        input.references?.length ? JSON.stringify(input.references.map((r) => r.trim()).filter(Boolean)) : null,
        now,
        now,
      ],
    );
    return id;
  },

  /** Edits the explanation, evidence, confidence and references (not the endpoints or type). */
  async updateEdge(
    db: SqlDatabase,
    id: ID,
    input: { explanation: string; evidence: string; confidence: number; references: string[] },
    now = Date.now(),
  ): Promise<void> {
    const edge = await db.getFirstAsync<EdgeRow>('SELECT * FROM concept_edges WHERE id = ?', [id]);
    if (!edge) throw new Error('This connection no longer exists');
    const problem = edgeProblem({ fromId: edge.from_id, toId: edge.to_id, type: mapEdge(edge).type, explanation: input.explanation, confidence: input.confidence });
    if (problem) throw new Error(problem);
    const refs = input.references.map((r) => r.trim()).filter(Boolean);
    await db.runAsync('UPDATE concept_edges SET explanation = ?, evidence = ?, confidence = ?, references_json = ?, updated_at = ? WHERE id = ?', [
      input.explanation.trim(),
      input.evidence.trim(),
      input.confidence,
      refs.length ? JSON.stringify(refs) : null,
      now,
      id,
    ]);
  },

  async setEdgeStatus(db: SqlDatabase, id: ID, status: EdgeStatus, now = Date.now()): Promise<void> {
    if (status === 'accepted') {
      const edge = await db.getFirstAsync<EdgeRow>('SELECT * FROM concept_edges WHERE id = ?', [id]);
      if (edge?.type === 'prerequisite_of') {
        const prereqs = await db.getAllAsync<{ from_id: string; to_id: string }>(
          "SELECT from_id, to_id FROM concept_edges WHERE type = 'prerequisite_of' AND status = 'accepted' AND id != ?",
          [id],
        );
        if (createsPrerequisiteCycle(prereqs.map((e) => ({ fromId: e.from_id, toId: e.to_id })), edge.from_id, edge.to_id)) {
          throw new Error('Accepting this would make a loop of prerequisites');
        }
      }
    }
    await db.runAsync('UPDATE concept_edges SET status = ?, updated_at = ? WHERE id = ?', [status, now, id]);
  },

  async removeEdge(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM concept_edges WHERE id = ?', [id]);
  },

  // ---- Evidence --------------------------------------------------------------
  async listEvidence(db: SqlDatabase, opts: { conceptId?: ID } = {}): Promise<Evidence[]> {
    const rows = opts.conceptId
      ? await db.getAllAsync<EvidenceRow>('SELECT * FROM learning_evidence WHERE concept_id = ? ORDER BY occurred_at, id', [opts.conceptId])
      : await db.getAllAsync<EvidenceRow>('SELECT * FROM learning_evidence ORDER BY occurred_at, id');
    return rows.map(mapEvidence);
  },

  async addEvidence(db: SqlDatabase, input: EvidenceInput, now = Date.now()): Promise<ID> {
    return insertEvidence(db, input, now);
  },

  async removeEvidence(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM learning_evidence WHERE id = ?', [id]);
  },

  /** Deletes evidence of one concept, or of every concept with null. Returns how many rows. */
  async clearEvidence(db: SqlDatabase, conceptId: ID | null): Promise<number> {
    let n = 0;
    await db.transaction(async () => {
      const r = conceptId
        ? await db.runAsync('DELETE FROM learning_evidence WHERE concept_id = ?', [conceptId])
        : await db.runAsync('DELETE FROM learning_evidence');
      n = r.changes;
      if (conceptId) await db.runAsync('DELETE FROM mastery_cache WHERE concept_id = ?', [conceptId]);
      else await db.runAsync('DELETE FROM mastery_cache');
    });
    return n;
  },

  async evidenceCount(db: SqlDatabase): Promise<number> {
    const row = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM learning_evidence');
    return row?.n ?? 0;
  },

  /**
   * Derives evidence from history recorded before concepts existed: every
   * flashcard review and every graded answer of a submitted attempt whose
   * topic maps to a concept. Safe to run again: existing rows are kept or
   * replaced, never duplicated.
   */
  async backfillEvidence(db: SqlDatabase): Promise<{ reviews: number; answers: number }> {
    const reviews = await db.getAllAsync<{ id: string; card_id: string; rating: number; state: number; reviewed_at: number; prev_at: number | null }>(
      `SELECT r.id, r.card_id, r.rating, r.state, r.reviewed_at,
              LAG(r.reviewed_at) OVER (PARTITION BY r.card_id ORDER BY r.reviewed_at, r.id) AS prev_at
       FROM flashcard_reviews r ORDER BY r.reviewed_at, r.id`,
    );
    const attempts = await db.getAllAsync<{ id: string }>('SELECT id FROM exam_attempts WHERE submitted_at IS NOT NULL ORDER BY submitted_at');
    const reviewRows = async () =>
      (await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM learning_evidence WHERE source_kind = 'flashcard_review'"))?.n ?? 0;
    const before = await reviewRows();
    let answers = 0;
    await db.transaction(async () => {
      for (const r of reviews) {
        const grade = Math.min(4, Math.max(1, r.rating)) as 1 | 2 | 3 | 4;
        await recordFlashcardEvidence(db, { reviewId: r.id, cardId: r.card_id, grade, previousState: r.state, lastReviewAt: r.prev_at, reviewedAt: r.reviewed_at });
      }
      // Exam evidence is replaced per answer, so this counts current rows, not new ones.
      for (const a of attempts) answers += await recordExamEvidence(db, a.id);
    });
    return { reviews: (await reviewRows()) - before, answers };
  },

  // ---- Mistake journal ---------------------------------------------------------
  async listMistakes(db: SqlDatabase, opts: { conceptId?: ID } = {}): Promise<Mistake[]> {
    const rows = opts.conceptId
      ? await db.getAllAsync<MistakeRow>(
          `${SELECT_MISTAKE} WHERE EXISTS (SELECT 1 FROM mistake_concepts mc WHERE mc.mistake_id = m.id AND mc.concept_id = ?) ORDER BY m.occurred_at DESC, m.id DESC`,
          [opts.conceptId],
        )
      : await db.getAllAsync<MistakeRow>(`${SELECT_MISTAKE} ORDER BY m.occurred_at DESC, m.id DESC`);
    return rows.map(mapMistake);
  },

  async getMistake(db: SqlDatabase, id: ID): Promise<Mistake | null> {
    const row = await db.getFirstAsync<MistakeRow>(`${SELECT_MISTAKE} WHERE m.id = ?`, [id]);
    return row ? mapMistake(row) : null;
  },

  /** The journal entry logged from a given source (e.g. an exam answer), if any. */
  async mistakeForSource(db: SqlDatabase, sourceKind: string, sourceId: string): Promise<ID | null> {
    const row = await db.getFirstAsync<{ id: string }>('SELECT id FROM mistakes WHERE source_kind = ? AND source_id = ? LIMIT 1', [sourceKind, sourceId]);
    return row?.id ?? null;
  },

  async createMistake(db: SqlDatabase, input: MistakeInput, now = Date.now()): Promise<ID> {
    const problem = mistakeProblem(input);
    if (problem) throw new Error(problem);
    if (!ERROR_TYPES.includes(input.errorType)) throw new Error('Unknown error type');
    const id = createId(now);
    await db.transaction(async () => {
      await db.runAsync(
        `INSERT INTO mistakes (id, course_id, problem, attempt, incorrect_step, correct_reasoning, suspected_cause, error_type, error_type_origin,
           status, sources, source_kind, source_id, occurred_at, next_review_at, reassessments, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'user', 'suspected', ?, ?, ?, ?, ?, NULL, ?, ?)`,
        [
          id,
          input.courseId,
          input.problem.trim(),
          input.attempt.trim(),
          input.incorrectStep.trim(),
          input.correctReasoning.trim(),
          input.suspectedCause.trim(),
          input.errorType,
          input.sources.length ? JSON.stringify(input.sources.map((s) => s.trim()).filter(Boolean)) : null,
          input.sourceKind ?? null,
          input.sourceId ?? null,
          input.occurredAt,
          input.nextReviewAt,
          now,
          now,
        ],
      );
      for (const c of new Set(input.conceptIds)) await db.runAsync('INSERT INTO mistake_concepts (mistake_id, concept_id) VALUES (?, ?)', [id, c]);
    });
    return id;
  },

  async updateMistake(db: SqlDatabase, id: ID, input: MistakeInput, now = Date.now()): Promise<void> {
    const problem = mistakeProblem(input);
    if (problem) throw new Error(problem);
    if (!ERROR_TYPES.includes(input.errorType)) throw new Error('Unknown error type');
    await db.transaction(async () => {
      const r = await db.runAsync(
        `UPDATE mistakes SET course_id = ?, problem = ?, attempt = ?, incorrect_step = ?, correct_reasoning = ?, suspected_cause = ?,
           error_type = ?, error_type_origin = 'user', sources = ?, occurred_at = ?, next_review_at = ?, updated_at = ? WHERE id = ?`,
        [
          input.courseId,
          input.problem.trim(),
          input.attempt.trim(),
          input.incorrectStep.trim(),
          input.correctReasoning.trim(),
          input.suspectedCause.trim(),
          input.errorType,
          input.sources.length ? JSON.stringify(input.sources.map((s) => s.trim()).filter(Boolean)) : null,
          input.occurredAt,
          input.nextReviewAt,
          now,
          id,
        ],
      );
      if (r.changes === 0) throw new Error('This entry no longer exists');
      await db.runAsync('DELETE FROM mistake_concepts WHERE mistake_id = ?', [id]);
      for (const c of new Set(input.conceptIds)) await db.runAsync('INSERT INTO mistake_concepts (mistake_id, concept_id) VALUES (?, ?)', [id, c]);
    });
  },

  async removeMistake(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM mistakes WHERE id = ?', [id]);
  },

  /**
   * Changes a mistake's status. "Resolved" is only accepted with a later,
   * independent success on a linked concept (see findResolvingEvidence);
   * otherwise this throws with the reason.
   */
  async setMistakeStatus(db: SqlDatabase, id: ID, status: MistakeStatus, now = Date.now()): Promise<void> {
    const m = await knowledgeRepo.getMistake(db, id);
    if (!m) throw new Error('This entry no longer exists');
    if (m.status === status) return;
    if (!allowedTransitions(m.status).includes(status)) throw new Error(`A ${m.status} entry cannot become ${status}`);
    if (status === 'resolved') {
      const evidence = await knowledgeRepo.evidenceForConcepts(db, m.conceptIds);
      const res = findResolvingEvidence(m, evidence);
      if (!res.ok) throw new Error(res.reason);
      await db.runAsync('UPDATE mistakes SET status = ?, resolved_at = ?, resolution_evidence_id = ?, updated_at = ? WHERE id = ?', [
        status,
        now,
        res.evidence.id,
        now,
        id,
      ]);
      return;
    }
    await db.runAsync('UPDATE mistakes SET status = ?, resolved_at = NULL, resolution_evidence_id = NULL, updated_at = ? WHERE id = ?', [status, now, id]);
  },

  async evidenceForConcepts(db: SqlDatabase, conceptIds: readonly ID[]): Promise<Evidence[]> {
    if (!conceptIds.length) return [];
    const rows = await db.getAllAsync<EvidenceRow>(
      `SELECT * FROM learning_evidence WHERE concept_id IN (${conceptIds.map(() => '?').join(', ')}) ORDER BY occurred_at, id`,
      conceptIds as SqlValue[],
    );
    return rows.map(mapEvidence);
  },

  /**
   * Records a delayed reassessment: a new problem on the same idea, attempted
   * after the mistake. It becomes self-check evidence on every linked concept
   * and is added to the entry's history. Returns whether the entry can now be
   * resolved.
   */
  async recordReassessment(
    db: SqlDatabase,
    id: ID,
    result: { outcome: number; independent: boolean; hintsUsed: number; confidence: number | null; kind: EvidenceKind; at?: number },
    now = Date.now(),
  ): Promise<{ canResolve: boolean; reason: string | null }> {
    const m = await knowledgeRepo.getMistake(db, id);
    if (!m) throw new Error('This entry no longer exists');
    if (!m.conceptIds.length) throw new Error('Link at least one concept first, so the result counts as evidence');
    const at = result.at ?? now;
    const evidenceIds: ID[] = [];
    await db.transaction(async () => {
      for (const [i, conceptId] of m.conceptIds.entries()) {
        evidenceIds.push(
          await insertEvidence(
            db,
            {
              conceptId,
              sourceKind: 'self_check',
              sourceId: `mistake:${id}`,
              occurredAt: at,
              outcome: result.outcome,
              independent: result.independent,
              hintsUsed: result.hintsUsed,
              kind: result.kind,
              difficulty: null,
              confidence: result.confidence,
              delayDays: Math.max(0, (at - m.occurredAt) / DAY_MS),
              notes: 'Reassessment from the mistake journal',
            },
            now + i,
          ),
        );
      }
      const entry: Reassessment = { at, outcome: result.outcome, independent: result.independent, hintsUsed: result.hintsUsed, confidence: result.confidence, evidenceIds };
      await db.runAsync('UPDATE mistakes SET reassessments = ?, updated_at = ? WHERE id = ?', [JSON.stringify([...m.reassessments, entry]), now, id]);
    });
    const res = findResolvingEvidence(m, await knowledgeRepo.evidenceForConcepts(db, m.conceptIds));
    return { canResolve: res.ok, reason: res.ok ? null : res.reason };
  },

  // ---- Derived estimates -------------------------------------------------------
  async readMasteryCache(db: SqlDatabase): Promise<MasteryCacheRow[]> {
    const rows = await db.getAllAsync<{
      concept_id: string;
      level: string;
      p_known: number | null;
      uncertainty: number;
      evidence_count: number;
      last_evidence_at: number | null;
      reason: string;
      model_version: number;
      computed_at: number;
    }>('SELECT * FROM mastery_cache');
    return rows.map((r) => ({
      conceptId: r.concept_id,
      level: r.level as Level,
      pKnown: r.p_known,
      uncertainty: r.uncertainty,
      evidenceCount: r.evidence_count,
      lastEvidenceAt: r.last_evidence_at,
      reason: r.reason,
      modelVersion: r.model_version,
      computedAt: r.computed_at,
    }));
  },

  /** Replaces the cache with freshly computed estimates. */
  async writeMasteryCache(db: SqlDatabase, rows: readonly MasteryCacheRow[]): Promise<void> {
    await db.transaction(async () => {
      await db.runAsync('DELETE FROM mastery_cache');
      for (const r of rows) {
        await db.runAsync(
          `INSERT INTO mastery_cache (concept_id, level, p_known, uncertainty, evidence_count, last_evidence_at, reason, model_version, computed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [r.conceptId, r.level, r.pKnown, r.uncertainty, r.evidenceCount, r.lastEvidenceAt, r.reason, r.modelVersion, r.computedAt],
        );
      }
    });
  },

  // ---- Export ----------------------------------------------------------------
  /** Every learning record as plain data: original evidence and journal, no estimates. */
  async exportRecords(db: SqlDatabase) {
    const [concepts, edges, evidence, mistakes] = await Promise.all([
      knowledgeRepo.listConcepts(db),
      knowledgeRepo.listEdges(db),
      knowledgeRepo.listEvidence(db),
      knowledgeRepo.listMistakes(db),
    ]);
    return { concepts, edges, evidence, mistakes };
  },
};
