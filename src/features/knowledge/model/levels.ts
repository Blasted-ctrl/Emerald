import { chronological } from './bkt';
import {
  CONCEPTUAL_KINDS,
  DAY_MS,
  EVIDENCE_KIND_LABELS,
  PROCEDURAL_KINDS,
  RETENTION_DAYS,
  SUCCESS_THRESHOLD,
  type Evidence,
  type EvidenceKind,
  type Level,
} from './types';

/**
 * Seven levels with explicit rules. A level records the strongest kind of
 * evidence shown so far; p(known) and uncertainty describe the current state.
 *
 * - Unexplored: no evidence and no exposure. Never shown as weak.
 * - Introduced: exposure only (linked cards or assignments), or attempts
 *   without any success yet. Exposure alone never raises a level further.
 * - Recognized: a successful recall, or any success that only came with
 *   help or hints.
 * - Understood: a successful explanation, interpretation or model.
 * - Applied: an independent, hint-free success on a procedure, strategy or
 *   transfer problem.
 * - Proficient: independent, hint-free successes in at least two different
 *   kinds of evidence, at most a quarter of attempts used help or hints, and
 *   p(known) at least 0.70.
 * - Mastered: Proficient, plus an independent transfer success, plus an
 *   independent success at least 7 days after the previous evidence
 *   (retention), and p(known) at least 0.85.
 *
 * "Success" is an outcome of at least 0.8. "Independent success" also needs
 * independent work and no hints.
 */
export const PROFICIENT_MIN_P = 0.7;
export const MASTERED_MIN_P = 0.85;
export const MAX_HELP_SHARE = 0.25;
export const PROFICIENT_MIN_KINDS = 2;

export type LevelInput = {
  evidence: readonly Evidence[];
  /** Cards, assignments and other material linked to the concept. */
  exposure: number;
  /** BKT estimate, null without evidence. */
  pKnown: number | null;
};

export type LevelFacts = {
  evidenceCount: number;
  successCount: number;
  recallSuccess: boolean;
  conceptualSuccess: boolean;
  procedureIndependent: boolean;
  independentKinds: EvidenceKind[];
  helpShare: number;
  transferIndependent: boolean;
  retentionIndependent: boolean;
};

export type LevelResult = {
  level: Level;
  /** Why this level, in plain words. */
  reason: string;
  /** What the next level still needs, or null at Mastered. */
  missing: string | null;
  facts: LevelFacts;
};

export const isSuccess = (e: Pick<Evidence, 'outcome'>) => e.outcome >= SUCCESS_THRESHOLD;
export const isIndependentSuccess = (e: Pick<Evidence, 'outcome' | 'independent' | 'hintsUsed'>) =>
  isSuccess(e) && e.independent && e.hintsUsed === 0;

/**
 * Delay of each observation in days: the source's own delay when it knows
 * one (a flashcard's time since its last review), otherwise the gap since the
 * previous evidence on the concept. The first observation has no delay.
 */
export function effectiveDelays(evidence: readonly Evidence[]): Map<string, number | null> {
  const out = new Map<string, number | null>();
  let prev: Evidence | null = null;
  for (const e of chronological(evidence)) {
    out.set(e.id, e.delayDays ?? (prev ? (e.occurredAt - prev.occurredAt) / DAY_MS : null));
    prev = e;
  }
  return out;
}

export function levelFacts(evidence: readonly Evidence[]): LevelFacts {
  const delays = effectiveDelays(evidence);
  const kinds = new Set<EvidenceKind>();
  let helped = 0;
  for (const e of evidence) {
    if (isIndependentSuccess(e)) kinds.add(e.kind);
    if (!e.independent || e.hintsUsed > 0) helped++;
  }
  return {
    evidenceCount: evidence.length,
    successCount: evidence.filter(isSuccess).length,
    recallSuccess: evidence.some((e) => e.kind === 'recall' && isSuccess(e)),
    conceptualSuccess: evidence.some((e) => CONCEPTUAL_KINDS.includes(e.kind) && isSuccess(e)),
    procedureIndependent: evidence.some((e) => (PROCEDURAL_KINDS.includes(e.kind) || e.kind === 'transfer') && isIndependentSuccess(e)),
    independentKinds: [...kinds].sort(),
    helpShare: evidence.length ? helped / evidence.length : 0,
    transferIndependent: evidence.some((e) => e.kind === 'transfer' && isIndependentSuccess(e)),
    retentionIndependent: evidence.some((e) => isIndependentSuccess(e) && (delays.get(e.id) ?? 0) >= RETENTION_DAYS),
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pct = (p: number) => `${Math.round(p * 100)}%`;

function proficientProblems(f: LevelFacts, p: number | null): string[] {
  const out: string[] = [];
  if (f.independentKinds.length < PROFICIENT_MIN_KINDS) {
    out.push(
      f.independentKinds.length === 0
        ? 'independent, hint-free successes in two kinds of evidence'
        : `an independent success in a kind other than ${EVIDENCE_KIND_LABELS[f.independentKinds[0]!].toLowerCase()}`,
    );
  }
  if (f.helpShare > MAX_HELP_SHARE) out.push(`fewer attempts with help or hints (now ${pct(f.helpShare)}, at most ${pct(MAX_HELP_SHARE)})`);
  if (p == null || p < PROFICIENT_MIN_P) out.push(`p(known) of at least ${pct(PROFICIENT_MIN_P)}${p == null ? '' : ` (now ${pct(p)})`}`);
  return out;
}

function masteredProblems(f: LevelFacts, p: number | null): string[] {
  const out: string[] = [];
  if (!f.transferIndependent) out.push('an independent success on a transfer problem (a new context)');
  if (!f.retentionIndependent) out.push(`an independent success at least ${RETENTION_DAYS} days after the previous attempt`);
  if (p == null || p < MASTERED_MIN_P) out.push(`p(known) of at least ${pct(MASTERED_MIN_P)}${p == null ? '' : ` (now ${pct(p)})`}`);
  return out;
}

const join = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

export function classifyLevel({ evidence, exposure, pKnown }: LevelInput): LevelResult {
  const f = levelFacts(evidence);
  const result = (level: Level, reason: string, missing: string | null): LevelResult => ({ level, reason, missing, facts: f });

  if (f.evidenceCount === 0) {
    if (exposure === 0) return result('unexplored', 'No evidence yet, and no cards or assignments are linked.', 'Introduced needs linked material or a first attempt.');
    return result(
      'introduced',
      `Exposure only: ${plural(exposure, 'linked item')} and no attempts yet. Notes and cards count as exposure, not as knowing.`,
      'Recognized needs a successful recall.',
    );
  }

  const prof = proficientProblems(f, pKnown);
  if (prof.length === 0) {
    const mast = masteredProblems(f, pKnown);
    if (mast.length === 0) {
      return result(
        'mastered',
        `Mastered: independent successes in ${f.independentKinds.length} kinds of evidence including transfer, a success after at least ${RETENTION_DAYS} days, and p(known) ${pct(pKnown!)}.`,
        null,
      );
    }
    return result(
      'proficient',
      `Proficient: independent successes in ${join(f.independentKinds.map((k) => EVIDENCE_KIND_LABELS[k].toLowerCase()))}, with help in ${pct(f.helpShare)} of attempts.`,
      `Mastered needs ${join(mast)}.`,
    );
  }
  const profMissing = `Proficient needs ${join(prof)}.`;
  if (f.procedureIndependent) return result('applied', 'Applied: solved a procedure, strategy or transfer problem independently, without hints.', profMissing);
  if (f.conceptualSuccess) return result('understood', 'Understood: a successful explanation, interpretation or model.', 'Applied needs an independent, hint-free success on a procedure, strategy or transfer problem.');
  if (f.recallSuccess) return result('recognized', 'Recognized: recalled it successfully.', 'Understood needs a successful explanation, interpretation or model.');
  if (f.successCount > 0) {
    return result(
      'recognized',
      'Recognized: succeeded only with help or hints so far.',
      'Applied needs an independent, hint-free success on a procedure, strategy or transfer problem.',
    );
  }
  return result(
    'introduced',
    `${plural(f.evidenceCount, 'attempt')} recorded, none successful yet.`,
    'Recognized needs a successful recall.',
  );
}

