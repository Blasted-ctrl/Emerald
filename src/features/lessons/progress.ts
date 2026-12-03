import { parseNumber } from '@/features/drills/scoring';

import type { CheckBlock, LessonBlock, PredictionBlock } from './schema';

/**
 * What the student has done with each block, saved after every interaction
 * so a lesson resumes where it was left. States are keyed by block id, so a
 * lesson edited between sessions keeps the work on blocks that still exist.
 */
export type BlockState = {
  /** Explanation read, Lab visited, reflection saved: the block is done. */
  done?: boolean;
  /** Worked example: steps shown so far. */
  revealed?: number;
  /** Prediction or check: the chosen option. */
  choice?: number | null;
  /** Prediction, check, recall or reflection: what was typed. */
  text?: string;
  /** Prediction or recall: the answer has been shown. */
  shown?: boolean;
  /** Check: marked at least once; `correct` is the first attempt's result. */
  attempts?: number;
  correct?: boolean | null;
  /** Check answered right on a later attempt. */
  solved?: boolean;
  /** Recall: the student's own rating after the reveal. */
  rating?: RecallRating;
};

export type RecallRating = 'missed' | 'partly' | 'got';
export const RECALL_OUTCOME: Record<RecallRating, number> = { missed: 0, partly: 0.5, got: 1 };

export type LessonState = Record<string, BlockState>;

export type Progress = {
  /** Increases on every restart, so each run records its own evidence. */
  run: number;
  currentIndex: number;
  state: LessonState;
  startedAt: number;
  updatedAt: number;
  completedAt: number | null;
};

const MAX_TEXT = 4000;

/** Reads stored state defensively: unknown or malformed entries are dropped. */
export function parseState(json: string | null | undefined): LessonState {
  if (!json) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return {};
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: LessonState = {};
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== 'object' || v === null) continue;
    const s = v as Record<string, unknown>;
    const st: BlockState = {};
    if (s.done === true) st.done = true;
    if (typeof s.revealed === 'number' && Number.isInteger(s.revealed) && s.revealed >= 0) st.revealed = s.revealed;
    if (typeof s.choice === 'number' && Number.isInteger(s.choice) && s.choice >= 0) st.choice = s.choice;
    if (typeof s.text === 'string') st.text = s.text.slice(0, MAX_TEXT);
    if (s.shown === true) st.shown = true;
    if (typeof s.attempts === 'number' && Number.isInteger(s.attempts) && s.attempts >= 0) st.attempts = s.attempts;
    if (typeof s.correct === 'boolean') st.correct = s.correct;
    if (s.solved === true) st.solved = true;
    if (s.rating === 'missed' || s.rating === 'partly' || s.rating === 'got') st.rating = s.rating;
    out[id] = st;
  }
  return out;
}

/** Keeps only states of blocks the lesson still has. */
export function pruneState(blocks: readonly LessonBlock[], state: LessonState): LessonState {
  const out: LessonState = {};
  for (const b of blocks) if (state[b.id]) out[b.id] = state[b.id]!;
  return out;
}

export function isComplete(block: LessonBlock, s: BlockState | undefined): boolean {
  if (!s) return false;
  switch (block.type) {
    case 'explanation':
    case 'lab':
    case 'reflection':
      return !!s.done;
    case 'worked_example':
      return (s.revealed ?? 0) >= block.steps.length;
    case 'prediction':
      return !!s.shown;
    case 'check':
      return (s.attempts ?? 0) > 0;
    case 'recall':
      return !!s.rating;
  }
}

export function completion(blocks: readonly LessonBlock[], state: LessonState): { done: number; total: number } {
  return { done: blocks.filter((b) => isComplete(b, state[b.id])).length, total: blocks.length };
}

/**
 * Where to resume: the saved position when that block still needs work,
 * otherwise the next unfinished block after it, otherwise the first
 * unfinished block, otherwise the saved position.
 */
export function resumeIndex(blocks: readonly LessonBlock[], progress: Pick<Progress, 'currentIndex' | 'state'> | null): number {
  if (!blocks.length) return 0;
  if (!progress) return 0;
  const saved = Math.min(Math.max(0, progress.currentIndex), blocks.length - 1);
  if (!isComplete(blocks[saved]!, progress.state[blocks[saved]!.id])) return saved;
  const next = blocks.findIndex((b, i) => i > saved && !isComplete(b, progress.state[b.id]));
  if (next >= 0) return next;
  const any = blocks.findIndex((b) => !isComplete(b, progress.state[b.id]));
  return any >= 0 ? any : saved;
}

/** A block the student may move past without doing it (only the ones that ask for a commitment block the way). */
export function canAdvance(block: LessonBlock, s: BlockState | undefined): boolean {
  if (block.type === 'prediction' || block.type === 'check') return isComplete(block, s);
  return true;
}

// ---- Marking ----------------------------------------------------------------

const norm = (t: string) => t.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.。]+$/, '').trim();

export type Mark = { correct: boolean; readable: boolean };

/** Marks a check answer: the chosen option, a number within tolerance, or an accepted text. */
export function markCheck(block: CheckBlock, answer: { choice?: number | null; text?: string }): Mark {
  switch (block.format) {
    case 'choice':
      if (answer.choice == null) return { correct: false, readable: false };
      return { correct: answer.choice === block.correctIndex, readable: true };
    case 'numeric': {
      const value = parseNumber(stripUnit(answer.text ?? '', block.unit));
      if (value == null || block.answer == null) return { correct: false, readable: false };
      const tol = Math.max(block.tolerance ?? 0, Math.abs(block.answer) * 1e-9);
      return { correct: Math.abs(value - block.answer) <= tol, readable: true };
    }
    case 'text': {
      const t = norm(answer.text ?? '');
      if (!t) return { correct: false, readable: false };
      return { correct: block.accepted.some((a) => norm(a) === t), readable: true };
    }
  }
}

function stripUnit(text: string, unit: string): string {
  const t = text.trim();
  const u = unit.trim();
  if (u && t.toLowerCase().endsWith(u.toLowerCase())) return t.slice(0, t.length - u.length).trim();
  return t;
}

/** A committed prediction with a known answer is marked; a free one is not. */
export function markPrediction(block: PredictionBlock, choice: number | null | undefined): boolean | null {
  if (!block.options.length || block.correctIndex == null || choice == null) return null;
  return choice === block.correctIndex;
}

/** The correct answer as text, for feedback. */
export function expectedAnswer(block: CheckBlock): string {
  switch (block.format) {
    case 'choice':
      return block.correctIndex != null ? (block.options[block.correctIndex] ?? '') : '';
    case 'numeric':
      return block.answer == null ? '' : `${block.answer}${block.tolerance ? ` ± ${block.tolerance}` : ''}${block.unit ? ` ${block.unit}` : ''}`;
    case 'text':
      return block.accepted[0] ?? '';
  }
}

/**
 * What an answer is evidence of, in the learner model's terms: choosing
 * among options is recall, computing a number is procedure, wording an
 * answer is explanation, a marked prediction is modelling.
 */
export function evidenceKindForBlock(block: LessonBlock): 'recall' | 'procedure' | 'explanation' | 'modeling' | null {
  switch (block.type) {
    case 'check':
      return block.format === 'choice' ? 'recall' : block.format === 'numeric' ? 'procedure' : 'explanation';
    case 'recall':
      return 'recall';
    case 'prediction':
      return block.options.length && block.correctIndex != null ? 'modeling' : null;
    default:
      return null;
  }
}
