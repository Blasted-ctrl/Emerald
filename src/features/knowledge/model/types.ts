/**
 * Shared vocabulary of the learner model. Plain data, no React, no database.
 *
 * Evidence is the original record of what happened (a review, a graded
 * answer, a self-check). Everything else here (levels, p(known),
 * uncertainty, calibration) is an estimate derived from evidence and can be
 * recomputed from it at any time.
 */

export const LEVELS = ['unexplored', 'introduced', 'recognized', 'understood', 'applied', 'proficient', 'mastered'] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_LABELS: Record<Level, string> = {
  unexplored: 'Unexplored',
  introduced: 'Introduced',
  recognized: 'Recognized',
  understood: 'Understood',
  applied: 'Applied',
  proficient: 'Proficient',
  mastered: 'Mastered',
};

export function levelRank(level: Level): number {
  return LEVELS.indexOf(level);
}

export const EVIDENCE_KINDS = ['recall', 'procedure', 'explanation', 'modeling', 'interpretation', 'transfer', 'strategy'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const EVIDENCE_KIND_LABELS: Record<EvidenceKind, string> = {
  recall: 'Recall',
  procedure: 'Procedure',
  explanation: 'Explanation',
  modeling: 'Modeling',
  interpretation: 'Interpretation',
  transfer: 'Transfer',
  strategy: 'Strategy',
};

/** Kinds that show conceptual understanding rather than recall or execution. */
export const CONCEPTUAL_KINDS: readonly EvidenceKind[] = ['explanation', 'interpretation', 'modeling'];
/** Kinds that show the learner can carry out a method. */
export const PROCEDURAL_KINDS: readonly EvidenceKind[] = ['procedure', 'strategy'];

export const SOURCE_KINDS = ['flashcard_review', 'exam_answer', 'self_check', 'tutor', 'lab_prediction', 'manual'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const SOURCE_LABELS: Record<SourceKind, string> = {
  flashcard_review: 'Flashcard review',
  exam_answer: 'Practice exam',
  self_check: 'Self-check',
  tutor: 'Tutor session',
  lab_prediction: 'Lab prediction',
  manual: 'Logged by hand',
};

export const EDGE_TYPES = [
  'prerequisite_of',
  'application_of',
  'derived_from',
  'equivalent_representation',
  'generalization_of',
  'special_case_of',
  'computational_implementation_of',
  'physical_interpretation_of',
  'contrasts_with',
  'commonly_confused_with',
] as const;
export type EdgeType = (typeof EDGE_TYPES)[number];

export const EDGE_LABELS: Record<EdgeType, string> = {
  prerequisite_of: 'Prerequisite of',
  application_of: 'Application of',
  derived_from: 'Derived from',
  equivalent_representation: 'Equivalent representation',
  generalization_of: 'Generalization of',
  special_case_of: 'Special case of',
  computational_implementation_of: 'Computational implementation of',
  physical_interpretation_of: 'Physical interpretation of',
  contrasts_with: 'Contrasts with',
  commonly_confused_with: 'Commonly confused with',
};

/** How an edge reads from its target: "Derivatives — requires — Limits". */
export const EDGE_INVERSE_LABELS: Record<EdgeType, string> = {
  prerequisite_of: 'Requires',
  application_of: 'Applied in',
  derived_from: 'Gives rise to',
  equivalent_representation: 'Equivalent representation',
  generalization_of: 'Generalized by',
  special_case_of: 'Has special case',
  computational_implementation_of: 'Implemented by',
  physical_interpretation_of: 'Physically interpreted as',
  contrasts_with: 'Contrasts with',
  commonly_confused_with: 'Commonly confused with',
};

/** One line on what each type means, for the connection form. */
export const EDGE_HINTS: Record<EdgeType, string> = {
  prerequisite_of: 'Needed before the other can be understood',
  application_of: 'Uses the other to solve a problem',
  derived_from: 'Follows from the other by reasoning or algebra',
  equivalent_representation: 'The same idea in another form',
  generalization_of: 'Covers the other as one case',
  special_case_of: 'One case of the other',
  computational_implementation_of: 'Code or an algorithm that computes the other',
  physical_interpretation_of: 'What the other means physically',
  contrasts_with: 'Differs in a way worth noticing',
  commonly_confused_with: 'Often mistaken for the other',
};

/** Undirected relations: A–B means the same as B–A. */
export const SYMMETRIC_EDGES: readonly EdgeType[] = ['equivalent_representation', 'contrasts_with', 'commonly_confused_with'];

export const EDGE_STATUSES = ['suggested', 'accepted', 'rejected'] as const;
export type EdgeStatus = (typeof EDGE_STATUSES)[number];
export const EDGE_ORIGINS = ['user', 'ai', 'system'] as const;
export type EdgeOrigin = (typeof EDGE_ORIGINS)[number];

export const ERROR_TYPES = [
  'notation',
  'prerequisite',
  'concept',
  'strategy',
  'algebra',
  'arithmetic',
  'interpretation',
  'identity',
  'hint',
  'retention',
  'unclassified',
] as const;
export type ErrorType = (typeof ERROR_TYPES)[number];

export const ERROR_TYPE_LABELS: Record<ErrorType, string> = {
  notation: 'Notation',
  prerequisite: 'Missing prerequisite',
  concept: 'Concept',
  strategy: 'Strategy',
  algebra: 'Algebra',
  arithmetic: 'Arithmetic',
  interpretation: 'Interpretation',
  identity: 'Identity or rule',
  hint: 'Relied on a hint',
  retention: 'Forgot it',
  unclassified: 'Not classified',
};

export const MISTAKE_STATUSES = ['suspected', 'verified', 'rejected', 'resolved'] as const;
export type MistakeStatus = (typeof MISTAKE_STATUSES)[number];

export const MISTAKE_STATUS_LABELS: Record<MistakeStatus, string> = {
  suspected: 'Suspected',
  verified: 'Verified',
  rejected: 'Rejected',
  resolved: 'Resolved',
};

/** One observation of the learner working with a concept. */
export type Evidence = {
  id: string;
  conceptId: string;
  sourceKind: SourceKind;
  sourceId: string | null;
  occurredAt: number;
  /** 0 = failed, 1 = fully correct; partial credit in between. */
  outcome: number;
  /** Worked without help from people, notes or worked solutions. */
  independent: boolean;
  hintsUsed: number;
  kind: EvidenceKind;
  /** 0 easy .. 1 hard; null when unknown. */
  difficulty: number | null;
  /** Self-rated confidence before seeing the result, 1..5. */
  confidence: number | null;
  /** Days since this item was last practised, when the source knows it. */
  delayDays: number | null;
  notes: string;
};

export const DAY_MS = 86_400_000;

/** An outcome at or above this counts as a success. */
export const SUCCESS_THRESHOLD = 0.8;
/** Gap that makes a success count as retention. */
export const RETENTION_DAYS = 7;
