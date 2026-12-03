/**
 * Drill items. Built-in banks work offline and are checked deterministically;
 * nothing here needs the AI server.
 */

export type DrillKind = 'strategy' | 'literacy';

export type GraphSpec = {
  /** Sample points of the curve, in data units. */
  points: { x: number; y: number }[];
  xLabel: string;
  yLabel: string;
  xRange: [number, number];
  yRange: [number, number];
};

type Base = {
  id: string;
  category: string;
  /** Markdown with $...$ maths. */
  prompt: string;
  /** Why the answer is right; shown after answering. */
  explanation: string;
  graph?: GraphSpec;
};

/** Pick one option. Strategy items list methods and carry the cues that decide them. */
export type ChoiceItem = Base & { kind: 'choice'; options: string[]; answer: number; cues?: string[] };
/** A number, within an absolute tolerance. */
export type NumericItem = Base & { kind: 'numeric'; answer: number; tolerance: number; unit?: string };
/** An order-of-magnitude estimate: full credit within `factor`, half within factor squared. */
export type EstimateItem = Base & { kind: 'estimate'; answer: number; factor: number; unit: string };

export type DrillItem = ChoiceItem | NumericItem | EstimateItem;

export type DrillCategory = {
  id: string;
  label: string;
  description: string;
  /** Concept or topic name this category most likely belongs to, for automatic evidence matching. */
  topicName: string;
};
