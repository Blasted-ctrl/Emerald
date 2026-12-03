import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

export type AiFeature =
  | 'tutor'
  | 'study_guide'
  | 'cards'
  | 'exam'
  | 'grading'
  | 'handwriting'
  | 'study_plan'
  | 'studio'
  | 'audio_question'
  | 'syllabus'
  | 'ask'
  | 'live'
  | 'embeddings'
  | 'transcription'
  | 'lesson';

export type UsageTotals = { requests: number; inputTokens: number; outputTokens: number };

/** Token usage of every AI request, whatever feature made it. */
export const aiUsageRepo = {
  async record(
    db: SqlDatabase,
    feature: AiFeature,
    model: string | null,
    usage: { inputTokens: number | null; outputTokens: number | null },
    now = Date.now(),
  ): Promise<void> {
    await db.runAsync('INSERT INTO ai_usage (id, feature, model, tokens_in, tokens_out, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      createId(now),
      feature,
      model,
      usage.inputTokens,
      usage.outputTokens,
      now,
    ]);
  },

  async totals(db: SqlDatabase, since = 0): Promise<UsageTotals & { byFeature: Record<string, UsageTotals> }> {
    const rows = await db.getAllAsync<{ feature: string; requests: number; tin: number | null; tout: number | null }>(
      `SELECT feature, COUNT(*) AS requests, SUM(tokens_in) AS tin, SUM(tokens_out) AS tout
       FROM ai_usage WHERE created_at >= ? GROUP BY feature`,
      [since],
    );
    const byFeature: Record<string, UsageTotals> = {};
    const total: UsageTotals = { requests: 0, inputTokens: 0, outputTokens: 0 };
    for (const r of rows) {
      byFeature[r.feature] = { requests: r.requests, inputTokens: r.tin ?? 0, outputTokens: r.tout ?? 0 };
      total.requests += r.requests;
      total.inputTokens += r.tin ?? 0;
      total.outputTokens += r.tout ?? 0;
    }
    return { ...total, byFeature };
  },
};
