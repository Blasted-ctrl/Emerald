import type { EvidenceKind } from '@/features/knowledge/model/types';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';
import { conceptIdsFor } from './learningEvidence';

/**
 * Strategy recognition and mathematical literacy drill answers. Each answer
 * is stored as it happened; when it maps to a concept (chosen by the student,
 * or matched by the drill category's topic name) it also becomes learner-
 * model evidence: "strategy" for recognition drills, so choosing a method is
 * tracked apart from carrying it out ("procedure"), and "interpretation" for
 * literacy drills.
 */

export type DrillKindDb = 'strategy' | 'literacy';

export type DrillAttemptInput = {
  drill: DrillKindDb;
  category: string;
  itemId: string;
  prompt: string;
  response: string;
  expected: string;
  outcome: number;
  justification?: string;
  /** Whether the reason named the deciding feature; null when not asked. */
  justified?: boolean | null;
  confidence?: number | null;
  durationMs?: number | null;
  /** Concept chosen by the student; when null, `topicName` is matched instead. */
  conceptId?: ID | null;
  topicName?: string | null;
};

export type DrillAttempt = {
  id: ID;
  drill: DrillKindDb;
  category: string;
  itemId: string;
  prompt: string;
  response: string;
  expected: string;
  outcome: number;
  justification: string;
  justified: boolean | null;
  conceptId: ID | null;
  createdAt: number;
};

export type CategoryStats = { category: string; attempts: number; mean: number; recentMean: number | null; lastAt: number };

export const DRILL_EVIDENCE_KIND: Record<DrillKindDb, EvidenceKind> = { strategy: 'strategy', literacy: 'interpretation' };

export function validateAttempt(a: DrillAttemptInput): string | null {
  if (a.drill !== 'strategy' && a.drill !== 'literacy') return 'Unknown drill';
  if (!a.category || !a.itemId) return 'Missing item';
  if (!(a.outcome >= 0 && a.outcome <= 1)) return 'Outcome must be between 0 and 1';
  if (a.confidence != null && !(Number.isInteger(a.confidence) && a.confidence >= 1 && a.confidence <= 5)) return 'Confidence must be 1 to 5';
  return null;
}

export const drillsRepo = {
  /** Stores one answer and its evidence together. Returns the attempt id and how many concepts it counted for. */
  async record(db: SqlDatabase, a: DrillAttemptInput, now = Date.now()): Promise<{ id: ID; concepts: ID[] }> {
    const problem = validateAttempt(a);
    if (problem) throw new Error(problem);
    const id = createId(now);
    let concepts: ID[] = [];
    await db.transaction(async () => {
      if (a.conceptId) {
        const exists = await db.getFirstAsync('SELECT 1 FROM concepts WHERE id = ?', [a.conceptId]);
        concepts = exists ? [a.conceptId] : [];
      } else if (a.topicName) {
        concepts = await conceptIdsFor(db, { topicId: null, topicName: a.topicName, courseId: null });
      }
      await db.runAsync(
        `INSERT INTO drill_attempts (id, drill, category, item_id, prompt, response, expected, outcome, justification, justified, confidence, duration_ms, concept_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          a.drill,
          a.category,
          a.itemId,
          a.prompt.slice(0, 2000),
          a.response.slice(0, 2000),
          a.expected.slice(0, 500),
          a.outcome,
          (a.justification ?? '').trim().slice(0, 2000),
          a.justified == null ? null : a.justified ? 1 : 0,
          a.confidence ?? null,
          a.durationMs ?? null,
          concepts[0] ?? null,
          now,
        ],
      );
      for (const [i, conceptId] of concepts.entries()) {
        await db.runAsync(
          `INSERT INTO learning_evidence (id, concept_id, source_kind, source_id, occurred_at, outcome, independent, hints_used, kind, difficulty, confidence, delay_days, notes, created_at)
           VALUES (?, ?, 'self_check', ?, ?, ?, 1, 0, ?, NULL, ?, NULL, ?, ?)`,
          [
            createId(now + i + 1),
            conceptId,
            `drill:${id}`,
            now,
            a.outcome,
            DRILL_EVIDENCE_KIND[a.drill],
            a.confidence ?? null,
            a.drill === 'strategy' ? 'Strategy recognition drill' : 'Mathematical literacy drill',
            now,
          ],
        );
      }
    });
    return { id, concepts };
  },

  /** Per category: attempts, mean outcome, mean of the last five, last time. */
  async stats(db: SqlDatabase, drill: DrillKindDb): Promise<CategoryStats[]> {
    const rows = await db.getAllAsync<{ category: string; outcome: number; created_at: number }>(
      'SELECT category, outcome, created_at FROM drill_attempts WHERE drill = ? ORDER BY created_at DESC, id DESC',
      [drill],
    );
    const by = new Map<string, { outcomes: number[]; lastAt: number }>();
    for (const r of rows) {
      const s = by.get(r.category) ?? { outcomes: [], lastAt: r.created_at };
      s.outcomes.push(r.outcome);
      by.set(r.category, s);
    }
    return [...by.entries()].map(([category, s]) => {
      const recent = s.outcomes.slice(0, 5);
      return {
        category,
        attempts: s.outcomes.length,
        mean: s.outcomes.reduce((a, b) => a + b, 0) / s.outcomes.length,
        recentMean: recent.length >= 3 ? recent.reduce((a, b) => a + b, 0) / recent.length : null,
        lastAt: s.lastAt,
      };
    });
  },

  async recent(db: SqlDatabase, drill: DrillKindDb, limit = 20): Promise<DrillAttempt[]> {
    const rows = await db.getAllAsync<{
      id: string;
      drill: string;
      category: string;
      item_id: string;
      prompt: string;
      response: string;
      expected: string;
      outcome: number;
      justification: string;
      justified: number | null;
      concept_id: string | null;
      created_at: number;
    }>('SELECT * FROM drill_attempts WHERE drill = ? ORDER BY created_at DESC, id DESC LIMIT ?', [drill, limit]);
    return rows.map((r) => ({
      id: r.id,
      drill: r.drill === 'literacy' ? 'literacy' : 'strategy',
      category: r.category,
      itemId: r.item_id,
      prompt: r.prompt,
      response: r.response,
      expected: r.expected,
      outcome: r.outcome,
      justification: r.justification,
      justified: r.justified == null ? null : r.justified === 1,
      conceptId: r.concept_id,
      createdAt: r.created_at,
    }));
  },

  /** Deletes every attempt of one drill kind with the evidence they wrote. */
  async clear(db: SqlDatabase, drill: DrillKindDb): Promise<number> {
    let n = 0;
    await db.transaction(async () => {
      await db.runAsync(
        "DELETE FROM learning_evidence WHERE source_kind = 'self_check' AND source_id IN (SELECT 'drill:' || id FROM drill_attempts WHERE drill = ?)",
        [drill],
      );
      n = (await db.runAsync('DELETE FROM drill_attempts WHERE drill = ?', [drill])).changes;
    });
    return n;
  },
};
