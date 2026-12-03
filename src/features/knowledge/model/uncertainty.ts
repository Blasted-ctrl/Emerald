import { DAY_MS, type Evidence } from './types';

/**
 * How much the estimate for a concept can be trusted, 0 (firm) .. 1 (no idea).
 *
 * Method: each observation is a weighted vote for "succeeds" (its outcome)
 * and "fails" (1 - outcome) in a Beta(1 + successes, 1 + failures)
 * distribution, starting from the uniform Beta(1, 1). The uncertainty is the
 * standard deviation of that Beta divided by the standard deviation of the
 * uniform distribution (sqrt(1/12)), so no evidence gives exactly 1.
 *
 * Weights:
 * - recency: exp(-age / 90 days), so old evidence counts less and the
 *   estimate grows uncertain again when a concept is not practised;
 * - help: work that was not independent, or used hints, counts half.
 *
 * Examples (all recent, independent successes): 1 → 0.82, 5 → 0.43,
 * 20 → 0.15. Mixed results stay less certain than consistent ones.
 */
export const RECENCY_DAYS = 90;
const UNIFORM_SD = Math.sqrt(1 / 12);

export function evidenceWeight(e: Pick<Evidence, 'occurredAt' | 'independent' | 'hintsUsed'>, now: number): number {
  const ageDays = Math.max(0, (now - e.occurredAt) / DAY_MS);
  const help = e.independent && e.hintsUsed === 0 ? 1 : 0.5;
  return help * Math.exp(-ageDays / RECENCY_DAYS);
}

export function uncertainty(evidence: readonly Evidence[], now: number): number {
  let a = 1;
  let b = 1;
  for (const e of evidence) {
    const w = evidenceWeight(e, now);
    const o = Math.min(1, Math.max(0, e.outcome));
    a += w * o;
    b += w * (1 - o);
  }
  const n = a + b;
  const sd = Math.sqrt((a * b) / (n * n * (n + 1)));
  return Math.min(1, sd / UNIFORM_SD);
}

export type UncertaintyBand = 'none' | 'high' | 'moderate' | 'low';

export function uncertaintyBand(u: number, evidenceCount: number): UncertaintyBand {
  if (evidenceCount === 0) return 'none';
  if (u >= 0.6) return 'high';
  if (u >= 0.3) return 'moderate';
  return 'low';
}

export const UNCERTAINTY_LABELS: Record<UncertaintyBand, string> = {
  none: 'No evidence yet',
  high: 'Very uncertain',
  moderate: 'Somewhat uncertain',
  low: 'Fairly certain',
};
