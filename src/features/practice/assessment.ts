import type { EvidenceKind } from '@/features/knowledge/model/types';

import type { QuestionType } from './model';

/**
 * What a question asks the student to do, independent of how the answer is
 * given (`QuestionType` is the format: multiple choice, maths, handwritten,
 * ...). "Explain" can be a short answer or handwritten; "spot the error" can
 * be multiple choice. Each type maps to the kind of evidence a graded answer
 * gives the learner model.
 */
export const ASSESSMENT_TYPES = [
  'recall',
  'calculate',
  'explain',
  'derive',
  'spot_error',
  'predict',
  'compare',
  'model',
  'interpret_graph',
  'proof',
  'algorithm',
  'strategy',
  'unfamiliar',
  'teach_back',
] as const;
export type AssessmentType = (typeof ASSESSMENT_TYPES)[number];

export const ASSESSMENT_LABELS: Record<AssessmentType, string> = {
  recall: 'Recall',
  calculate: 'Calculate',
  explain: 'Explain',
  derive: 'Derive',
  spot_error: 'Spot the error',
  predict: 'Predict',
  compare: 'Compare',
  model: 'Model',
  interpret_graph: 'Interpret a graph',
  proof: 'Proof',
  algorithm: 'Algorithm',
  strategy: 'Choose a method',
  unfamiliar: 'Unfamiliar problem',
  teach_back: 'Teach back',
};

/** One line for pickers and for the generation prompt. */
export const ASSESSMENT_HINTS: Record<AssessmentType, string> = {
  recall: 'State a definition, fact or formula from memory.',
  calculate: 'Carry out a known procedure to get a result.',
  explain: 'Say why something is true or why a method works, in words.',
  derive: 'Obtain a result step by step from stated starting points.',
  spot_error: 'Find and correct the first wrong step in a worked solution.',
  predict: 'Say what will happen before calculating or simulating, with a reason.',
  compare: 'Set two ideas, methods or results side by side: what is shared and what differs.',
  model: 'Turn a real situation into equations or a diagram, stating the assumptions.',
  interpret_graph: 'Read a graph or plot described in the question and say what it shows.',
  proof: 'Prove a statement rigorously.',
  algorithm: 'Design, trace or analyse an algorithm or data structure.',
  strategy: 'Choose the method that fits and justify the choice, without necessarily solving.',
  unfamiliar: 'Use the idea in a context the student has not practised (transfer).',
  teach_back: 'Explain the idea as if teaching a classmate who missed the lecture.',
};

/** What a graded answer of each type is evidence of. */
export const ASSESSMENT_EVIDENCE: Record<AssessmentType, EvidenceKind> = {
  recall: 'recall',
  calculate: 'procedure',
  explain: 'explanation',
  derive: 'procedure',
  spot_error: 'interpretation',
  predict: 'modeling',
  compare: 'explanation',
  model: 'modeling',
  interpret_graph: 'interpretation',
  proof: 'procedure',
  algorithm: 'procedure',
  strategy: 'strategy',
  unfamiliar: 'transfer',
  teach_back: 'explanation',
};

/** Answer formats that suit each type, best first. Used for defaults and checks. */
export const ASSESSMENT_FORMATS: Record<AssessmentType, readonly QuestionType[]> = {
  recall: ['short_answer', 'multiple_choice', 'true_false'],
  calculate: ['math', 'short_answer', 'handwritten'],
  explain: ['short_answer', 'handwritten'],
  derive: ['handwritten', 'math'],
  spot_error: ['multiple_choice', 'short_answer', 'handwritten'],
  predict: ['multiple_choice', 'short_answer'],
  compare: ['short_answer', 'handwritten'],
  model: ['handwritten', 'short_answer', 'math'],
  interpret_graph: ['multiple_choice', 'short_answer', 'math'],
  proof: ['handwritten'],
  algorithm: ['code', 'short_answer', 'handwritten'],
  strategy: ['multiple_choice', 'short_answer'],
  unfamiliar: ['handwritten', 'math', 'short_answer'],
  teach_back: ['short_answer', 'handwritten'],
};

export function isAssessmentType(v: unknown): v is AssessmentType {
  return typeof v === 'string' && (ASSESSMENT_TYPES as readonly string[]).includes(v);
}

/** Stored value → type, or null for older questions and unknown values. */
export function parseAssessment(raw: string | null | undefined): AssessmentType | null {
  return isAssessmentType(raw) ? raw : null;
}
