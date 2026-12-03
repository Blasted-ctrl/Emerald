import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

export const OBSERVATION_KINDS = [
  'strength',
  'difficulty',
  'misconception',
  'habit',
  'preference',
  'goal',
] as const;
export type ObservationKind = (typeof OBSERVATION_KINDS)[number];

export const OBSERVATION_KIND_LABELS: Record<ObservationKind, string> = {
  strength: 'Strength',
  difficulty: 'Finds hard',
  misconception: 'Misconception',
  habit: 'Study habit',
  preference: 'Preference',
  goal: 'Goal',
};

export const MAX_STATEMENT = 240;

export type Observation = {
  id: string;
  kind: ObservationKind;
  statement: string;
  evidence: string;
  origin: 'user' | 'records';
  sourceKey: string | null;
  shareWithTutor: boolean;
  courseId: string | null;
  conceptId: string | null;
  createdAt: number;
  updatedAt: number;
};

export type ObservationInput = Pick<
  Observation,
  'kind' | 'statement' | 'evidence' | 'shareWithTutor' | 'courseId' | 'conceptId'
>;

/** A suggestion read from the records; becomes an observation only when kept. */
export type ObservationSuggestion = Pick<
  Observation,
  'kind' | 'statement' | 'evidence' | 'courseId' | 'conceptId'
> & { sourceKey: string };

type Row = {
  id: string;
  kind: string;
  statement: string;
  evidence: string;
  origin: string;
  source_key: string | null;
  share_with_tutor: number;
  course_id: string | null;
  concept_id: string | null;
  created_at: number;
  updated_at: number;
};

const map = (r: Row): Observation => ({
  id: r.id,
  kind: (OBSERVATION_KINDS as readonly string[]).includes(r.kind)
    ? (r.kind as ObservationKind)
    : 'habit',
  statement: r.statement,
  evidence: r.evidence,
  origin: r.origin === 'records' ? 'records' : 'user',
  sourceKey: r.source_key,
  shareWithTutor: r.share_with_tutor === 1,
  courseId: r.course_id,
  conceptId: r.concept_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export function validateObservation(
  input: Pick<ObservationInput, 'kind' | 'statement'>,
): string | null {
  const s = input.statement.trim();
  if (!s) return 'Write the observation';
  if (s.length > MAX_STATEMENT) return `Keep it under ${MAX_STATEMENT} characters`;
  if (!(OBSERVATION_KINDS as readonly string[]).includes(input.kind)) return 'Unknown kind';
  return null;
}

export const observationsRepo = {
  /** Active observations, most recently changed first. */
  async list(db: SqlDatabase): Promise<Observation[]> {
    const rows = await db.getAllAsync<Row>(
      "SELECT * FROM learner_observations WHERE status = 'active' ORDER BY updated_at DESC",
    );
    return rows.map(map);
  },

  async get(db: SqlDatabase, id: string): Promise<Observation | null> {
    const row = await db.getFirstAsync<Row>(
      "SELECT * FROM learner_observations WHERE id = ? AND status = 'active'",
      [id],
    );
    return row ? map(row) : null;
  },

  /** Source keys already kept or dismissed, so suggestions are not repeated. */
  async decidedKeys(db: SqlDatabase): Promise<Set<string>> {
    const rows = await db.getAllAsync<{ source_key: string }>(
      'SELECT source_key FROM learner_observations WHERE source_key IS NOT NULL',
    );
    return new Set(rows.map((r) => r.source_key));
  },

  async create(db: SqlDatabase, input: ObservationInput, now = Date.now()): Promise<string> {
    const problem = validateObservation(input);
    if (problem) throw new Error(problem);
    const id = createId(now);
    await db.runAsync(
      `INSERT INTO learner_observations (id, kind, statement, evidence, origin, source_key, status, share_with_tutor, course_id, concept_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'user', NULL, 'active', ?, ?, ?, ?, ?)`,
      [
        id,
        input.kind,
        input.statement.trim(),
        input.evidence.trim(),
        input.shareWithTutor ? 1 : 0,
        input.courseId,
        input.conceptId,
        now,
        now,
      ],
    );
    return id;
  },

  /** Keeps a suggestion, optionally reworded by the student. */
  async keep(
    db: SqlDatabase,
    s: ObservationSuggestion,
    statement = s.statement,
    now = Date.now(),
  ): Promise<string> {
    const problem = validateObservation({ kind: s.kind, statement });
    if (problem) throw new Error(problem);
    const id = createId(now);
    await db.runAsync(
      `INSERT INTO learner_observations (id, kind, statement, evidence, origin, source_key, status, share_with_tutor, course_id, concept_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'records', ?, 'active', 1, ?, ?, ?, ?)
       ON CONFLICT(source_key) WHERE source_key IS NOT NULL DO UPDATE SET status = 'active', statement = excluded.statement, evidence = excluded.evidence, updated_at = excluded.updated_at`,
      [id, s.kind, statement.trim(), s.evidence, s.sourceKey, s.courseId, s.conceptId, now, now],
    );
    const row = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM learner_observations WHERE source_key = ?',
      [s.sourceKey],
    );
    return row?.id ?? id;
  },

  /** Hides a suggestion for good without keeping it. */
  async dismiss(db: SqlDatabase, s: ObservationSuggestion, now = Date.now()): Promise<void> {
    await db.runAsync(
      `INSERT INTO learner_observations (id, kind, statement, evidence, origin, source_key, status, share_with_tutor, course_id, concept_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'records', ?, 'dismissed', 0, ?, ?, ?, ?)
       ON CONFLICT(source_key) WHERE source_key IS NOT NULL DO UPDATE SET status = 'dismissed', updated_at = excluded.updated_at`,
      [
        createId(now),
        s.kind,
        s.statement,
        s.evidence,
        s.sourceKey,
        s.courseId,
        s.conceptId,
        now,
        now,
      ],
    );
  },

  async update(
    db: SqlDatabase,
    id: string,
    input: ObservationInput,
    now = Date.now(),
  ): Promise<void> {
    const problem = validateObservation(input);
    if (problem) throw new Error(problem);
    await db.runAsync(
      'UPDATE learner_observations SET kind = ?, statement = ?, evidence = ?, share_with_tutor = ?, course_id = ?, concept_id = ?, updated_at = ? WHERE id = ?',
      [
        input.kind,
        input.statement.trim(),
        input.evidence.trim(),
        input.shareWithTutor ? 1 : 0,
        input.courseId,
        input.conceptId,
        now,
        id,
      ],
    );
  },

  async setShared(db: SqlDatabase, id: string, share: boolean, now = Date.now()): Promise<void> {
    await db.runAsync(
      'UPDATE learner_observations SET share_with_tutor = ?, updated_at = ? WHERE id = ?',
      [share ? 1 : 0, now, id],
    );
  },

  /**
   * Deletes an observation. One kept from the records stays as a dismissed
   * marker (statement and evidence cleared) so it is not suggested again.
   */
  async remove(db: SqlDatabase, id: string, now = Date.now()): Promise<void> {
    await db.runAsync('DELETE FROM learner_observations WHERE id = ? AND source_key IS NULL', [id]);
    await db.runAsync(
      "UPDATE learner_observations SET status = 'dismissed', statement = '-', evidence = '', share_with_tutor = 0, updated_at = ? WHERE id = ?",
      [now, id],
    );
  },

  /** Deletes everything, including dismissed markers, so suggestions start afresh. */
  async clear(db: SqlDatabase): Promise<void> {
    await db.runAsync('DELETE FROM learner_observations');
  },
};
