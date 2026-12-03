import { pKnown } from './bkt';
import { classifyLevel, type LevelResult } from './levels';
import type { Evidence, Level } from './types';
import { uncertainty, uncertaintyBand, type UncertaintyBand } from './uncertainty';

/** Bumped when a rule or prior changes, so cached estimates can be told apart. */
export const MODEL_VERSION = 1;

export type ConceptEstimate = {
  level: Level;
  reason: string;
  missing: string | null;
  /** null when there is no evidence: unassessed is not the same as weak. */
  pKnown: number | null;
  /** 0 firm .. 1 no idea. */
  uncertainty: number;
  band: UncertaintyBand;
  evidenceCount: number;
  lastEvidenceAt: number | null;
  exposure: number;
  facts: LevelResult['facts'];
};

export function estimateConcept(evidence: readonly Evidence[], exposure: number, now: number): ConceptEstimate {
  const p = pKnown(evidence);
  const lv = classifyLevel({ evidence, exposure, pKnown: p });
  const u = uncertainty(evidence, now);
  return {
    level: lv.level,
    reason: lv.reason,
    missing: lv.missing,
    pKnown: p,
    uncertainty: u,
    band: uncertaintyBand(u, evidence.length),
    evidenceCount: evidence.length,
    lastEvidenceAt: evidence.reduce<number | null>((m, e) => (m == null || e.occurredAt > m ? e.occurredAt : m), null),
    exposure,
    facts: lv.facts,
  };
}
