import { parseVisualization, validateVisualization, type Visualization, type VisualizationType } from '@/features/lab/schema';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

/**
 * Lab experiments and Prediction Lab records. Experiments are stored as the
 * JSON of a validated visualisation and validated again on the way out, so a
 * damaged or hand-edited row is reported instead of reaching a renderer.
 */

export type SavedExperiment = {
  id: ID;
  kind: VisualizationType;
  title: string;
  createdAt: number;
  updatedAt: number;
} & ({ valid: true; viz: Visualization } | { valid: false; errors: string[] });

export type PredictionRecord = {
  id: ID;
  kind: string;
  params: unknown;
  prediction: unknown;
  reason: string;
  outcome: unknown;
  correct: boolean;
  explanation: string;
  createdAt: number;
};

export type PredictionInput = {
  kind: string;
  params: unknown;
  prediction: unknown;
  reason: string;
  outcome: unknown;
  correct: boolean;
  explanation?: string;
};

export type PredictionStats = {
  total: number;
  correct: number;
  /** Predictions made with a reason of at least a few words. */
  reasoned: number;
  /** Wrong predictions the student went back and explained. */
  explained: number;
  wrong: number;
};

type ExperimentRow = { id: string; kind: string; title: string; schema: string; created_at: number; updated_at: number };
type PredictionRow = {
  id: string;
  kind: string;
  params: string;
  prediction: string;
  reason: string;
  outcome: string;
  correct: number;
  explanation: string;
  created_at: number;
};

const MAX_REASON = 500;
const MAX_TITLE = 120;

function mapExperiment(r: ExperimentRow): SavedExperiment {
  const base = { id: r.id, kind: r.kind as VisualizationType, title: r.title, createdAt: r.created_at, updatedAt: r.updated_at };
  const v = parseVisualization(r.schema);
  return v.ok ? { ...base, valid: true, viz: v.value } : { ...base, valid: false, errors: v.errors };
}

function parseJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

function mapPrediction(r: PredictionRow): PredictionRecord {
  return {
    id: r.id,
    kind: r.kind,
    params: parseJson(r.params),
    prediction: parseJson(r.prediction),
    reason: r.reason,
    outcome: parseJson(r.outcome),
    correct: r.correct === 1,
    explanation: r.explanation,
    createdAt: r.created_at,
  };
}

function cleanTitle(title: string): string {
  const t = title.trim().replace(/\s+/g, ' ');
  if (!t) throw new Error('Give the experiment a name');
  return t.slice(0, MAX_TITLE);
}

export const labRepo = {
  /** Saves a new experiment, or overwrites `id` when given. Rejects invalid schemas. */
  async saveExperiment(db: SqlDatabase, input: { id?: ID; title: string; viz: unknown }, now = Date.now()): Promise<ID> {
    const title = cleanTitle(input.title);
    const checked = validateVisualization(input.viz);
    if (!checked.ok) throw new Error(`Experiment is not valid: ${checked.errors.slice(0, 3).join('; ')}`);
    const viz = { ...checked.value, title };
    const json = JSON.stringify(viz);
    if (input.id) {
      const r = await db.runAsync('UPDATE lab_experiments SET kind = ?, title = ?, schema = ?, updated_at = ? WHERE id = ?', [
        viz.type,
        title,
        json,
        now,
        input.id,
      ]);
      if (r.changes === 0) throw new Error('That saved experiment no longer exists');
      return input.id;
    }
    const id = createId(now);
    await db.runAsync('INSERT INTO lab_experiments (id, kind, title, schema, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
      id,
      viz.type,
      title,
      json,
      now,
      now,
    ]);
    return id;
  },

  async getExperiment(db: SqlDatabase, id: ID): Promise<SavedExperiment | null> {
    const r = await db.getFirstAsync<ExperimentRow>('SELECT * FROM lab_experiments WHERE id = ?', [id]);
    return r ? mapExperiment(r) : null;
  },

  /** Most recently changed first; `kind` limits to one visualisation type. */
  async listExperiments(db: SqlDatabase, options: { kind?: VisualizationType } = {}): Promise<SavedExperiment[]> {
    const rows = options.kind
      ? await db.getAllAsync<ExperimentRow>('SELECT * FROM lab_experiments WHERE kind = ? ORDER BY updated_at DESC', [options.kind])
      : await db.getAllAsync<ExperimentRow>('SELECT * FROM lab_experiments ORDER BY updated_at DESC');
    return rows.map(mapExperiment);
  },

  async renameExperiment(db: SqlDatabase, id: ID, title: string, now = Date.now()): Promise<void> {
    const existing = await labRepo.getExperiment(db, id);
    if (!existing) throw new Error('That saved experiment no longer exists');
    const t = cleanTitle(title);
    if (existing.valid) {
      await db.runAsync('UPDATE lab_experiments SET title = ?, schema = ?, updated_at = ? WHERE id = ?', [t, JSON.stringify({ ...existing.viz, title: t }), now, id]);
    } else {
      await db.runAsync('UPDATE lab_experiments SET title = ?, updated_at = ? WHERE id = ?', [t, now, id]);
    }
  },

  async removeExperiment(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM lab_experiments WHERE id = ?', [id]);
  },

  async recordPrediction(db: SqlDatabase, input: PredictionInput, now = Date.now()): Promise<ID> {
    if (!input.kind.trim()) throw new Error('Prediction needs an experiment kind');
    const id = createId(now);
    await db.runAsync(
      `INSERT INTO lab_predictions (id, kind, params, prediction, reason, outcome, correct, explanation, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.kind,
        JSON.stringify(input.params ?? null),
        JSON.stringify(input.prediction ?? null),
        input.reason.trim().slice(0, MAX_REASON),
        JSON.stringify(input.outcome ?? null),
        input.correct ? 1 : 0,
        (input.explanation ?? '').trim().slice(0, MAX_REASON),
        now,
      ],
    );
    return id;
  },

  async setExplanation(db: SqlDatabase, id: ID, explanation: string): Promise<void> {
    const r = await db.runAsync('UPDATE lab_predictions SET explanation = ? WHERE id = ?', [explanation.trim().slice(0, MAX_REASON), id]);
    if (r.changes === 0) throw new Error('That prediction no longer exists');
  },

  async listPredictions(db: SqlDatabase, options: { kind?: string; limit?: number } = {}): Promise<PredictionRecord[]> {
    const limit = Math.max(1, Math.min(500, options.limit ?? 50));
    const rows = options.kind
      ? await db.getAllAsync<PredictionRow>('SELECT * FROM lab_predictions WHERE kind = ? ORDER BY created_at DESC, id DESC LIMIT ?', [options.kind, limit])
      : await db.getAllAsync<PredictionRow>('SELECT * FROM lab_predictions ORDER BY created_at DESC, id DESC LIMIT ?', [limit]);
    return rows.map(mapPrediction);
  },

  async predictionStats(db: SqlDatabase, minReasonLength = 12): Promise<PredictionStats> {
    const r = await db.getFirstAsync<{ total: number; correct: number | null; reasoned: number | null; explained: number | null }>(
      `SELECT COUNT(*) AS total,
              SUM(correct) AS correct,
              SUM(CASE WHEN LENGTH(reason) >= ? THEN 1 ELSE 0 END) AS reasoned,
              SUM(CASE WHEN correct = 0 AND LENGTH(explanation) > 0 THEN 1 ELSE 0 END) AS explained
         FROM lab_predictions`,
      [minReasonLength],
    );
    const total = r?.total ?? 0;
    const correct = r?.correct ?? 0;
    return { total, correct, reasoned: r?.reasoned ?? 0, explained: r?.explained ?? 0, wrong: total - correct };
  },

  async removePrediction(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM lab_predictions WHERE id = ?', [id]);
  },
};
