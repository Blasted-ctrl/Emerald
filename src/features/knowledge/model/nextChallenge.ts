import type { ConceptEstimate } from './estimate';
import { MASTERED_MIN_P } from './levels';
import { DAY_MS, RETENTION_DAYS, type EvidenceKind } from './types';

/**
 * A deterministic suggestion for what to do next on a concept.
 *
 * 1. If a prerequisite has evidence and p(known) below 0.6, strengthen the
 *    weakest such prerequisite first (ties: lower p, then name).
 *    Prerequisites without evidence are not treated as weak.
 * 2. Otherwise ask for the evidence the next level is missing:
 *    Unexplored/Introduced → recall, Recognized → explanation,
 *    Understood → independent procedure, Applied → a second kind
 *    (explanation if not yet shown independently, else interpretation),
 *    Proficient → transfer, then a delayed retention check, then more
 *    independent practice until p(known) reaches the Mastered bar,
 *    Mastered → an occasional delayed check.
 */
export const WEAK_PREREQUISITE_P = 0.6;

export type PrerequisiteInfo = { id: string; name: string; estimate: ConceptEstimate };

export type NextChallenge =
  | { type: 'prerequisite'; conceptId: string; text: string }
  | { type: 'evidence'; kind: EvidenceKind; text: string; notBefore?: number };

const pct = (p: number) => `${Math.round(p * 100)}%`;

export function nextChallenge(
  concept: { name: string; estimate: ConceptEstimate },
  prerequisites: readonly PrerequisiteInfo[],
  now: number,
): NextChallenge {
  const weak = prerequisites
    .filter((p) => p.estimate.pKnown != null && p.estimate.pKnown < WEAK_PREREQUISITE_P)
    .sort((a, b) => a.estimate.pKnown! - b.estimate.pKnown! || a.name.localeCompare(b.name));
  if (weak.length) {
    const w = weak[0]!;
    return {
      type: 'prerequisite',
      conceptId: w.id,
      text: `Strengthen ${w.name} first. It is a prerequisite, and its estimate is ${pct(w.estimate.pKnown!)} from ${w.estimate.evidenceCount} ${w.estimate.evidenceCount === 1 ? 'attempt' : 'attempts'}.`,
    };
  }

  const e = concept.estimate;
  const name = concept.name;
  switch (e.level) {
    case 'unexplored':
    case 'introduced':
      return { type: 'evidence', kind: 'recall', text: `Recall check: state the key idea of ${name} without notes, then compare.` };
    case 'recognized':
      return { type: 'evidence', kind: 'explanation', text: `Explain ${name} in your own words, as if teaching it, then check against a source.` };
    case 'understood':
      return { type: 'evidence', kind: 'procedure', text: `Solve a problem that uses ${name} on your own, without hints or notes.` };
    case 'applied': {
      const kinds = e.facts.independentKinds;
      const kind: EvidenceKind = kinds.includes('explanation') ? 'interpretation' : 'explanation';
      return kind === 'explanation'
        ? { type: 'evidence', kind, text: `Explain why the method for ${name} works, without notes.` }
        : { type: 'evidence', kind, text: `Interpret a result that involves ${name}: what does it mean, and when would it be wrong?` };
    }
    case 'proficient': {
      if (!e.facts.transferIndependent) {
        return { type: 'evidence', kind: 'transfer', text: `Transfer: use ${name} on an unfamiliar problem from a different context, without hints.` };
      }
      if (!e.facts.retentionIndependent) {
        const notBefore = (e.lastEvidenceAt ?? now) + RETENTION_DAYS * DAY_MS;
        return {
          type: 'evidence',
          kind: 'procedure',
          text: `Retention check: solve a ${name} problem at least ${RETENTION_DAYS} days after your last attempt, without reviewing first.`,
          notBefore: notBefore > now ? notBefore : undefined,
        };
      }
      return {
        type: 'evidence',
        kind: 'procedure',
        text: `More independent practice on ${name}: the estimate is ${e.pKnown == null ? 'not available' : pct(e.pKnown)}, Mastered needs ${pct(MASTERED_MIN_P)}.`,
      };
    }
    case 'mastered':
      return { type: 'evidence', kind: 'transfer', text: `Keep it: an occasional delayed problem on ${name} in a new context.` };
  }
}
