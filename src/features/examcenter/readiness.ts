import { DAY_MS, type ConceptEstimate, type Evidence } from '@/features/knowledge/model';

/**
 * Exam readiness from the learner model. Pure, so it is unit tested.
 *
 * What it is: an estimate of the share of the exam's concepts the student
 * currently knows, weighted by how important each concept is for this exam,
 * shown as a range. What it is not: a predicted grade. It cannot see the
 * exam, the marking, time pressure or the student's state on the day.
 *
 * Method
 * - Each concept in scope contributes an interval. With evidence, the centre
 *   is the BKT p(known) and the half-width is 1.64 standard deviations of the
 *   model's uncertainty (uncertainty × sqrt(1/12), see knowledge/model/
 *   uncertainty), clamped to [0, 1]. Without evidence the interval is the
 *   whole of [0, 1]: unassessed is not weak, it is unknown.
 * - Intervals are averaged with importance weights (low 1, normal 2, high 3).
 *   The result is a range, never a single number, and it narrows only as
 *   evidence accumulates.
 * - Confidence in the range follows its width: under 0.25 is "fair", under
 *   0.5 "moderate", otherwise "low". With no evidence at all there is no
 *   estimate, only the list of what to check first.
 */

export type Importance = 1 | 2 | 3;

export const IMPORTANCE_LABELS: Record<Importance, string> = { 1: 'Low', 2: 'Normal', 3: 'High' };

export type ScopeConcept = {
  /** Concept id, or `topic:<id>` for a topic in scope without a concept yet. */
  id: string;
  name: string;
  importance: Importance;
  estimate: ConceptEstimate;
  evidence: readonly Evidence[];
  openMistakes: number;
  /** Accepted prerequisites with evidence and p(known) below 0.6. */
  weakPrerequisites: readonly { id: string; name: string; pKnown: number }[];
  /** True when the topic has no concept, so nothing can be recorded against it yet. */
  untracked: boolean;
};

export type MissingKind = 'none' | 'untracked' | 'independent' | 'application' | 'recent' | 'transfer';

export type MissingEvidence = { conceptId: string; name: string; kind: MissingKind; text: string; importance: Importance };

export type ReadinessConfidence = 'none' | 'low' | 'moderate' | 'fair';

export type Readiness = {
  total: number;
  assessed: number;
  /** Importance-weighted share of concepts with any evidence, 0..1. */
  coverage: number;
  /** Importance-weighted range over every concept in scope; null when nothing is assessed. */
  range: { low: number; high: number } | null;
  /** The same over assessed concepts only: what the evidence says where there is some. */
  assessedRange: { low: number; high: number } | null;
  confidence: ReadinessConfidence;
  missing: MissingEvidence[];
};

export const Z_90 = 1.64;
const UNIFORM_SD = Math.sqrt(1 / 12);
/** Evidence older than this is flagged as needing a fresh check. */
export const STALE_DAYS = 21;

export function conceptInterval(estimate: Pick<ConceptEstimate, 'pKnown' | 'uncertainty' | 'evidenceCount'>): { low: number; high: number } {
  if (estimate.pKnown == null || estimate.evidenceCount === 0) return { low: 0, high: 1 };
  const half = Z_90 * estimate.uncertainty * UNIFORM_SD;
  return { low: Math.max(0, estimate.pKnown - half), high: Math.min(1, estimate.pKnown + half) };
}

function weightedRange(items: readonly ScopeConcept[]): { low: number; high: number } | null {
  let w = 0;
  let lo = 0;
  let hi = 0;
  for (const c of items) {
    const i = conceptInterval(c.estimate);
    w += c.importance;
    lo += c.importance * i.low;
    hi += c.importance * i.high;
  }
  return w > 0 ? { low: lo / w, high: hi / w } : null;
}

export function confidenceFor(range: { low: number; high: number } | null): ReadinessConfidence {
  if (!range) return 'none';
  const width = range.high - range.low;
  if (width < 0.25) return 'fair';
  if (width < 0.5) return 'moderate';
  return 'low';
}

export const CONFIDENCE_LABELS: Record<ReadinessConfidence, string> = {
  none: 'No estimate yet',
  low: 'Very uncertain',
  moderate: 'Somewhat uncertain',
  fair: 'Fairly certain',
};

const MISSING_ORDER: Record<MissingKind, number> = { untracked: 0, none: 1, independent: 2, application: 3, recent: 4, transfer: 5 };

/** What each concept still needs before the estimate can be trusted, most important first. */
export function missingEvidence(items: readonly ScopeConcept[], now: number): MissingEvidence[] {
  const out: MissingEvidence[] = [];
  for (const c of items) {
    const base = { conceptId: c.id, name: c.name, importance: c.importance };
    if (c.untracked) {
      out.push({ ...base, kind: 'untracked', text: 'This topic has no concept yet, so nothing you do on it is counted.' });
      continue;
    }
    if (!c.evidence.length) {
      out.push({ ...base, kind: 'none', text: 'No evidence yet. One recall check or practice question tells more than a guess.' });
      continue;
    }
    if (!c.evidence.some((e) => e.outcome >= 0.8 && e.independent && e.hintsUsed === 0)) {
      out.push({ ...base, kind: 'independent', text: 'No success without help or hints yet. Try one on your own.' });
    } else if (c.evidence.every((e) => e.kind === 'recall')) {
      out.push({ ...base, kind: 'application', text: 'Only recall so far. Solve a problem or explain it to show you can use it.' });
    }
    const last = c.estimate.lastEvidenceAt;
    if (last != null && now - last > STALE_DAYS * DAY_MS) {
      const days = Math.floor((now - last) / DAY_MS);
      out.push({ ...base, kind: 'recent', text: `Last checked ${days} days ago. A fresh check shows what you still remember.` });
    }
    if (c.importance === 3 && !c.evidence.some((e) => e.kind === 'transfer')) {
      out.push({ ...base, kind: 'transfer', text: 'High importance and no unfamiliar problem yet. Try it in a new context.' });
    }
  }
  return out.sort((a, b) => b.importance - a.importance || MISSING_ORDER[a.kind] - MISSING_ORDER[b.kind] || a.name.localeCompare(b.name));
}

export function computeReadiness(items: readonly ScopeConcept[], now: number): Readiness {
  const assessedItems = items.filter((c) => c.estimate.evidenceCount > 0);
  const totalWeight = items.reduce((n, c) => n + c.importance, 0);
  const assessedWeight = assessedItems.reduce((n, c) => n + c.importance, 0);
  const range = assessedItems.length ? weightedRange(items) : null;
  return {
    total: items.length,
    assessed: assessedItems.length,
    coverage: totalWeight > 0 ? assessedWeight / totalWeight : 0,
    range,
    assessedRange: weightedRange(assessedItems),
    confidence: confidenceFor(range),
    missing: missingEvidence(items, now),
  };
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Plain sentence for the readiness card. Never phrased as a grade. */
export function describeReadiness(r: Readiness): string {
  if (!r.total) return 'Choose what the exam covers to see how ready you are.';
  if (!r.range) return `None of the ${r.total} concepts in this exam has evidence yet, so there is no estimate. Unassessed is not the same as weak.`;
  const low = pct(r.range.low);
  const high = pct(r.range.high);
  const covered = `${r.assessed} of ${r.total} concepts have evidence`;
  if (low === high) return `About ${low} of the exam's concepts are likely known (${covered}).`;
  return `Between ${low} and ${high} of the exam's concepts are likely known (${covered}). The range is wide where evidence is missing.`;
}

// ---- Priorities -------------------------------------------------------------

export type Priority = { conceptId: string; name: string; importance: Importance; score: number; reasons: string[] };

const IMPORTANCE_WEIGHT: Record<Importance, number> = { 1: 0.6, 2: 1, 3: 1.5 };
export const OVERDUE_DAYS = 14;

/**
 * Orders the exam's concepts by what to work on first. Every reason that
 * raises a score is listed, so the order can be checked:
 * - weakness: 1 - p(known); an unassessed concept counts 0.5 (unknown, not weak)
 * - coverage: +0.3 when there is no evidence at all
 * - prerequisites: +0.3 when an accepted prerequisite is weak
 * - overdue review: +0.2 when the last evidence is over 14 days old
 * - independence: +0.15 when over a quarter of attempts used help or hints
 * - open mistakes: +0.1 each, at most +0.3
 * all multiplied by importance (low 0.6, normal 1, high 1.5).
 */
export function prioritize(items: readonly ScopeConcept[], now: number): Priority[] {
  return items
    .map((c) => {
      const e = c.estimate;
      const reasons: string[] = [];
      let s = 0;
      if (e.pKnown == null) {
        s += 0.5 + 0.3;
        reasons.push(c.untracked ? 'Not tracked yet' : 'No evidence yet');
      } else {
        s += 1 - e.pKnown;
        if (e.pKnown < 0.6) reasons.push(`Estimate ${pct(e.pKnown)}`);
      }
      if (c.weakPrerequisites.length) {
        s += 0.3;
        reasons.push(`Weak prerequisite: ${c.weakPrerequisites.map((p) => p.name).join(', ')}`);
      }
      if (e.lastEvidenceAt != null && now - e.lastEvidenceAt > OVERDUE_DAYS * DAY_MS) {
        s += 0.2;
        reasons.push('Review overdue');
      }
      if (e.evidenceCount > 0 && e.facts.helpShare > 0.25) {
        s += 0.15;
        reasons.push('Often needed help');
      }
      if (c.openMistakes > 0) {
        s += Math.min(0.3, 0.1 * c.openMistakes);
        reasons.push(`${c.openMistakes} open ${c.openMistakes === 1 ? 'mistake' : 'mistakes'}`);
      }
      if (c.importance === 3) reasons.push('High importance');
      return { conceptId: c.id, name: c.name, importance: c.importance, score: Math.round(s * IMPORTANCE_WEIGHT[c.importance] * 1000) / 1000, reasons };
    })
    .sort((a, b) => b.score - a.score || b.importance - a.importance || a.name.localeCompare(b.name));
}

// ---- Matrix -------------------------------------------------------------------

export const ESTIMATE_BANDS = ['unknown', 'weak', 'developing', 'strong'] as const;
export type EstimateBand = (typeof ESTIMATE_BANDS)[number];
export const ESTIMATE_BAND_LABELS: Record<EstimateBand, string> = { unknown: 'No evidence', weak: 'Weak', developing: 'Developing', strong: 'Strong' };

export function estimateBand(e: Pick<ConceptEstimate, 'pKnown' | 'evidenceCount'>): EstimateBand {
  if (e.pKnown == null || e.evidenceCount === 0) return 'unknown';
  if (e.pKnown < 0.6) return 'weak';
  if (e.pKnown < 0.85) return 'developing';
  return 'strong';
}

/** Importance (rows, high first) by estimate band (columns): which concepts sit where. */
export function priorityMatrix(items: readonly ScopeConcept[]): { importance: Importance; cells: Record<EstimateBand, string[]> }[] {
  return ([3, 2, 1] as Importance[])
    .map((importance) => {
      const cells: Record<EstimateBand, string[]> = { unknown: [], weak: [], developing: [], strong: [] };
      for (const c of items) if (c.importance === importance) cells[estimateBand(c.estimate)].push(c.name);
      return { importance, cells };
    })
    .filter((row) => ESTIMATE_BANDS.some((b) => row.cells[b].length));
}

// ---- Objectives ---------------------------------------------------------------

export type ObjectiveStages = { introduced: boolean; practiced: boolean; assessed: boolean; mastered: boolean };

/**
 * Where a syllabus objective (tracked as a concept) stands:
 * introduced (linked material or any evidence), practiced (any evidence),
 * assessed (a graded practice-exam answer), mastered (the model's Mastered
 * level, which needs transfer and retention).
 */
export function objectiveStages(c: Pick<ScopeConcept, 'estimate' | 'evidence'>): ObjectiveStages {
  const e = c.estimate;
  return {
    introduced: e.exposure > 0 || e.evidenceCount > 0,
    practiced: e.evidenceCount > 0,
    assessed: c.evidence.some((x) => x.sourceKind === 'exam_answer'),
    mastered: e.level === 'mastered',
  };
}

// ---- Final revision -------------------------------------------------------------

/**
 * The last days before an exam: a short, fixed checklist rather than new
 * material. Returns nothing earlier than three days out or after the exam.
 */
export function finalRevision(daysLeft: number, top: readonly Priority[], openMistakes: number): string[] {
  if (daysLeft < 0 || daysLeft > 3) return [];
  const names = top.slice(0, 3).map((p) => p.name);
  const steps = [
    'One timed practice run under exam conditions, then go through every mistake.',
    names.length ? `Short recall checks on ${names.join(', ')}, without notes first.` : 'Short recall checks on the main topics, without notes first.',
  ];
  if (openMistakes) steps.push(`Re-try the ${openMistakes} open ${openMistakes === 1 ? 'entry' : 'entries'} in the mistake journal on fresh problems.`);
  steps.push('Check the practical requirements: time, room, permitted materials.');
  if (daysLeft <= 1) steps.push('Stop new material the evening before and sleep; recall suffers more from lost sleep than it gains from late cramming.');
  return steps;
}
