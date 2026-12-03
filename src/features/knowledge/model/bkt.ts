import type { Evidence } from './types';

/**
 * Bayesian Knowledge Tracing, one skill per concept.
 *
 * The learner either knows the concept (L) or not. Each observation is a
 * correct or incorrect attempt:
 *
 *   P(correct | known)     = 1 - slip
 *   P(correct | not known) = guess
 *
 * After the observation the posterior is updated with Bayes' rule, then
 * learning may happen: P(L') = P(L | obs) + (1 - P(L | obs)) * transit.
 *
 * Priors (documented, not fitted; there is too little data per learner):
 * - pL0 0.20  most concepts start unknown, but not certainly so
 * - pT  0.10  chance of learning from one attempt
 * - pG  0.20  chance of a correct answer without knowing
 * - pS  0.10  chance of a wrong answer despite knowing
 *
 * Adjustments per observation, so help and context are not mistaken for
 * knowledge:
 * - Recall items are easier to guess (recognition): guess +0.05.
 * - Each hint raises guess by 0.10 (at most three counted): a correct answer
 *   after hints says less about knowing.
 * - Work that was not independent raises guess by 0.20.
 * - Guess is capped at 0.60.
 * - Slip scales with difficulty: slip = pS * (0.5 + difficulty), so a hard
 *   item (1.0) raises slip by half to 0.15 and an easy one (0) halves it to 0.05;
 *   unknown difficulty counts as 0.5 (slip = pS). Slip is capped at 0.30.
 *
 * Partial outcomes (partial credit, a "Hard" flashcard rating) are treated as
 * soft evidence: the posterior is the outcome-weighted mix of the "correct"
 * and "incorrect" posteriors.
 *
 * There is no forgetting term in p(known); time is reflected in the
 * uncertainty measure and in the retention rule for levels instead, which
 * keeps each number explainable on its own.
 */
export type BktParams = { pL0: number; pT: number; pG: number; pS: number };

export const BKT_PRIORS: Readonly<BktParams> = { pL0: 0.2, pT: 0.1, pG: 0.2, pS: 0.1 };

const GUESS_CAP = 0.6;
const SLIP_CAP = 0.3;
const HINTS_COUNTED = 3;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export type Emission = { guess: number; slip: number; transit: number };

/** Guess and slip for one observation, adjusted for hints, help and difficulty. */
export function emissionFor(e: Pick<Evidence, 'kind' | 'hintsUsed' | 'independent' | 'difficulty'>, p: BktParams = BKT_PRIORS): Emission {
  let guess = p.pG;
  if (e.kind === 'recall') guess += 0.05;
  guess += 0.1 * Math.min(HINTS_COUNTED, Math.max(0, e.hintsUsed));
  if (!e.independent) guess += 0.2;
  const difficulty = e.difficulty == null ? 0.5 : clamp01(e.difficulty);
  const slip = p.pS * (0.5 + difficulty);
  return { guess: Math.min(GUESS_CAP, guess), slip: Math.min(SLIP_CAP, slip), transit: p.pT };
}

/** One BKT step: posterior after observing `outcome`, then the learning transition. */
export function bktStep(pKnown: number, outcome: number, em: Emission): number {
  const p = clamp01(pKnown);
  const o = clamp01(outcome);
  const { guess: g, slip: s, transit: t } = em;
  const pCorrect = p * (1 - s) + (1 - p) * g;
  const pWrong = p * s + (1 - p) * (1 - g);
  const postCorrect = pCorrect > 0 ? (p * (1 - s)) / pCorrect : p;
  const postWrong = pWrong > 0 ? (p * s) / pWrong : p;
  const post = o * postCorrect + (1 - o) * postWrong;
  return clamp01(post + (1 - post) * t);
}

/** Orders evidence oldest first, ties broken by id so results are stable. */
export function chronological<T extends Pick<Evidence, 'occurredAt' | 'id'>>(evidence: readonly T[]): T[] {
  return [...evidence].sort((a, b) => a.occurredAt - b.occurredAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * p(known) after all evidence, or null when there is none: with no evidence
 * the model has nothing to say, and the prior must not be shown as a score.
 */
export function pKnown(evidence: readonly Evidence[], p: BktParams = BKT_PRIORS): number | null {
  if (!evidence.length) return null;
  let known = p.pL0;
  for (const e of chronological(evidence)) known = bktStep(known, e.outcome, emissionFor(e, p));
  return known;
}

/** p(known) after each observation, for a trend line. */
export function pKnownTrace(evidence: readonly Evidence[], p: BktParams = BKT_PRIORS): { at: number; p: number }[] {
  let known = p.pL0;
  return chronological(evidence).map((e) => {
    known = bktStep(known, e.outcome, emissionFor(e, p));
    return { at: e.occurredAt, p: known };
  });
}
