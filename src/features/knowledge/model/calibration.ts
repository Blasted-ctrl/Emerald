import { isSuccess } from './levels';
import { CONCEPTUAL_KINDS, PROCEDURAL_KINDS, type Evidence } from './types';

/**
 * Confidence calibration, descriptive only. It compares what the learner
 * expected with what happened and says so in neutral words; it does not
 * diagnose the learner.
 *
 * - Confidence 1..5 is read as an expected chance of success:
 *   1 → 10%, 2 → 30%, 3 → 50%, 4 → 70%, 5 → 90%.
 * - Bias = mean expected chance − mean outcome over rated attempts. Above
 *   +0.15 reads as overconfident, below −0.15 as underconfident, otherwise
 *   calibrated. At least 3 rated attempts are needed to say anything.
 * - Brier score = mean (expected − outcome)², lower is better.
 * - Hint reliance: share of attempts that used hints or help, and the
 *   success rate with and without them.
 * - Procedural vs conceptual: success rates on procedure/strategy versus
 *   explanation/interpretation/modeling attempts; a difference of 0.25 or
 *   more with at least 2 attempts on each side is reported as a gap.
 */
export const MIN_RATED = 3;
export const BIAS_THRESHOLD = 0.15;
export const GAP_THRESHOLD = 0.25;
export const MIN_PER_SIDE = 2;

export const confidenceToChance = (c: number) => 0.1 + 0.2 * (Math.min(5, Math.max(1, Math.round(c))) - 1);

export type CalibrationLabel = 'insufficient' | 'calibrated' | 'overconfident' | 'underconfident';
export type GapLabel = 'insufficient' | 'even' | 'procedural_ahead' | 'conceptual_ahead';

export type Rate = { n: number; rate: number | null };

export type Calibration = {
  rated: number;
  meanExpected: number | null;
  meanOutcome: number | null;
  bias: number | null;
  brier: number | null;
  label: CalibrationLabel;
  hints: { helpedShare: number | null; withHelp: Rate; withoutHelp: Rate };
  gap: { procedural: Rate; conceptual: Rate; label: GapLabel };
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

function rate(evidence: readonly Evidence[]): Rate {
  return { n: evidence.length, rate: evidence.length ? evidence.filter(isSuccess).length / evidence.length : null };
}

export function calibrate(evidence: readonly Evidence[]): Calibration {
  const rated = evidence.filter((e) => e.confidence != null);
  const expected = rated.map((e) => confidenceToChance(e.confidence!));
  const outcomes = rated.map((e) => e.outcome);
  const meanExpected = mean(expected);
  const meanOutcome = mean(outcomes);
  const bias = meanExpected != null && meanOutcome != null ? meanExpected - meanOutcome : null;
  const brier = mean(expected.map((x, i) => (x - outcomes[i]!) ** 2));
  let label: CalibrationLabel = 'insufficient';
  if (rated.length >= MIN_RATED && bias != null) {
    label = bias > BIAS_THRESHOLD ? 'overconfident' : bias < -BIAS_THRESHOLD ? 'underconfident' : 'calibrated';
  }

  const helped = evidence.filter((e) => !e.independent || e.hintsUsed > 0);
  const unhelped = evidence.filter((e) => e.independent && e.hintsUsed === 0);

  const procedural = rate(evidence.filter((e) => PROCEDURAL_KINDS.includes(e.kind)));
  const conceptual = rate(evidence.filter((e) => CONCEPTUAL_KINDS.includes(e.kind)));
  let gapLabel: GapLabel = 'insufficient';
  if (procedural.n >= MIN_PER_SIDE && conceptual.n >= MIN_PER_SIDE) {
    const d = procedural.rate! - conceptual.rate!;
    gapLabel = d >= GAP_THRESHOLD ? 'procedural_ahead' : d <= -GAP_THRESHOLD ? 'conceptual_ahead' : 'even';
  }

  return {
    rated: rated.length,
    meanExpected,
    meanOutcome,
    bias,
    brier,
    label,
    hints: { helpedShare: evidence.length ? helped.length / evidence.length : null, withHelp: rate(helped), withoutHelp: rate(unhelped) },
    gap: { procedural, conceptual, label: gapLabel },
  };
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Neutral sentences describing a calibration, for display. */
export function describeCalibration(c: Calibration): string[] {
  const lines: string[] = [];
  if (c.label === 'insufficient') {
    lines.push(
      c.rated === 0
        ? 'No confidence ratings yet. Rate your confidence before checking an answer to see how it compares.'
        : `${c.rated} of ${MIN_RATED} confidence ratings needed before comparing them with results.`,
    );
  } else {
    const head = `Expected ${pct(c.meanExpected!)} on average, achieved ${pct(c.meanOutcome!)} over ${c.rated} rated attempts`;
    lines.push(
      c.label === 'overconfident'
        ? `${head}: confidence ran higher than results.`
        : c.label === 'underconfident'
          ? `${head}: results ran higher than confidence.`
          : `${head}: confidence matched results.`,
    );
  }
  if (c.hints.helpedShare != null && c.hints.withHelp.n > 0) {
    const w = c.hints.withHelp.rate;
    const wo = c.hints.withoutHelp.rate;
    lines.push(
      `${pct(c.hints.helpedShare)} of attempts used hints or help` +
        (w != null && wo != null ? ` (success ${pct(w)} with help, ${pct(wo)} without).` : w != null ? ` (success ${pct(w)} with help, none without yet).` : '.'),
    );
  }
  if (c.gap.label === 'procedural_ahead') {
    lines.push(`Procedure attempts succeed more often than explanation attempts (${pct(c.gap.procedural.rate!)} vs ${pct(c.gap.conceptual.rate!)}).`);
  } else if (c.gap.label === 'conceptual_ahead') {
    lines.push(`Explanation attempts succeed more often than procedure attempts (${pct(c.gap.conceptual.rate!)} vs ${pct(c.gap.procedural.rate!)}).`);
  } else if (c.gap.label === 'even') {
    lines.push('Procedure and explanation attempts succeed at similar rates.');
  }
  return lines;
}
