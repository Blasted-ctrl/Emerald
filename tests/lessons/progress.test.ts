/**
 * @jest-environment node
 */
import { planSession } from '@/features/focus/smartSession';
import {
  canAdvance,
  completion,
  evidenceKindForBlock,
  expectedAnswer,
  isComplete,
  markCheck,
  markPrediction,
  parseState,
  pruneState,
  resumeIndex,
} from '@/features/lessons/progress';
import type { CheckBlock, LessonBlock, PredictionBlock } from '@/features/lessons/schema';
import { lessonStep } from '@/features/lessons/sessionSteps';
import { STARTER_LESSON } from '@/features/lessons/starter';

const base = { id: 'q', type: 'check' as const, question: 'Q', options: [], correctIndex: null, answer: null, tolerance: null, unit: '', accepted: [], explanation: '', hint: '' };
const numeric: CheckBlock = { ...base, format: 'numeric', answer: 1000, tolerance: 1, unit: 'rad/s' };
const text: CheckBlock = { ...base, format: 'text', accepted: ["Ohm's law", 'V = IR'] };
const choice: CheckBlock = { ...base, format: 'choice', options: ['a', 'b'], correctIndex: 1 };
const blocks = STARTER_LESSON.content.blocks;

describe('marking', () => {
  it('marks numbers within tolerance, with units, fractions and powers of ten', () => {
    expect(markCheck(numeric, { text: '1000' })).toEqual({ correct: true, readable: true });
    expect(markCheck(numeric, { text: '1000.8 rad/s' }).correct).toBe(true);
    expect(markCheck(numeric, { text: '1x10^3' }).correct).toBe(true);
    expect(markCheck(numeric, { text: '1002' })).toEqual({ correct: false, readable: true });
    expect(markCheck(numeric, { text: 'about a thousand' })).toEqual({ correct: false, readable: false });
    const exact: CheckBlock = { ...numeric, answer: 0.75, tolerance: 0, unit: '' };
    expect(markCheck(exact, { text: '3/4' }).correct).toBe(true);
  });

  it('accepts listed text answers ignoring case, spacing and a final full stop', () => {
    expect(markCheck(text, { text: "  ohm's   LAW. " }).correct).toBe(true);
    expect(markCheck(text, { text: 'v = ir' }).correct).toBe(true);
    expect(markCheck(text, { text: 'Kirchhoff' })).toEqual({ correct: false, readable: true });
    expect(markCheck(text, { text: '   ' }).readable).toBe(false);
  });

  it('marks choices and predictions', () => {
    expect(markCheck(choice, { choice: 1 }).correct).toBe(true);
    expect(markCheck(choice, { choice: 0 }).correct).toBe(false);
    expect(markCheck(choice, { choice: null }).readable).toBe(false);
    const p = blocks[0] as PredictionBlock;
    expect(markPrediction(p, 2)).toBe(true);
    expect(markPrediction(p, 0)).toBe(false);
    expect(markPrediction({ ...p, options: [], correctIndex: null }, null)).toBeNull();
  });

  it('describes the expected answer and what each answer is evidence of', () => {
    expect(expectedAnswer(numeric)).toBe('1000 ± 1 rad/s');
    expect(expectedAnswer(choice)).toBe('b');
    expect(evidenceKindForBlock(choice)).toBe('recall');
    expect(evidenceKindForBlock(numeric)).toBe('procedure');
    expect(evidenceKindForBlock(text)).toBe('explanation');
    expect(evidenceKindForBlock(blocks[0]!)).toBe('modeling');
    expect(evidenceKindForBlock(blocks[1]!)).toBeNull();
  });
});

describe('progress and resume', () => {
  it('knows when each block is complete and whether the student may move on', () => {
    const [prediction, explanation, example, check] = blocks as [LessonBlock, LessonBlock, LessonBlock, LessonBlock];
    expect(isComplete(prediction, {})).toBe(false);
    expect(canAdvance(prediction, {})).toBe(false);
    expect(canAdvance(prediction, { shown: true, choice: 1 })).toBe(true);
    expect(canAdvance(explanation, undefined)).toBe(true);
    expect(isComplete(example, { revealed: 3 })).toBe(false);
    expect(isComplete(example, { revealed: 4 })).toBe(true);
    expect(canAdvance(check, { attempts: 0 })).toBe(false);
    expect(isComplete(check, { attempts: 1, correct: false })).toBe(true);
  });

  it('resumes at the saved block while it needs work, else at the next unfinished one', () => {
    expect(resumeIndex(blocks, null)).toBe(0);
    const state = { predict: { shown: true, choice: 2 }, explain: { done: true } };
    expect(resumeIndex(blocks, { currentIndex: 2, state })).toBe(2);
    expect(resumeIndex(blocks, { currentIndex: 1, state })).toBe(2);
    expect(resumeIndex(blocks, { currentIndex: 99, state })).toBe(blocks.length - 1);
    // Everything after the saved block done: go back to the first gap.
    const allButExample = Object.fromEntries(blocks.filter((b) => b.id !== 'example').map((b) => [b.id, { done: true, shown: true, attempts: 1, rating: 'got' as const }]));
    expect(resumeIndex(blocks, { currentIndex: 5, state: allButExample })).toBe(2);
    expect(completion(blocks, allButExample)).toEqual({ done: blocks.length - 1, total: blocks.length });
  });

  it('reads stored state defensively and forgets blocks that were deleted', () => {
    const parsed = parseState(JSON.stringify({ a: { done: true, revealed: -1, choice: 1.5, text: 'x', rating: 'great', attempts: 2, correct: false }, b: 'junk', c: null }));
    expect(parsed).toEqual({ a: { done: true, text: 'x', attempts: 2, correct: false } });
    expect(parseState('{oops')).toEqual({});
    expect(parseState('[1,2]')).toEqual({});
    expect(pruneState(blocks, { predict: { shown: true }, gone: { done: true } })).toEqual({ predict: { shown: true } });
  });
});

describe('lessons in smart sessions', () => {
  it('summarises what is left of a lesson from where it resumes', () => {
    const fresh = lessonStep({ id: 'l1', title: 'RLC' }, STARTER_LESSON.content, null)!;
    expect(fresh).toMatchObject({ started: false, remaining: blocks.map((b) => b.type) });
    const half = lessonStep({ id: 'l1', title: 'RLC' }, STARTER_LESSON.content, { currentIndex: 3, state: { predict: { shown: true }, explain: { done: true }, example: { revealed: 4 } } })!;
    expect(half.remaining[0]).toBe('check');
    expect(half.started).toBe(true);
    const all = Object.fromEntries(blocks.map((b) => [b.id, { done: true, shown: true, revealed: 9, attempts: 1, rating: 'got' as const }]));
    expect(lessonStep({ id: 'l1', title: 'RLC' }, STARTER_LESSON.content, { currentIndex: 7, state: all })).toBeNull();
  });

  it('adds a lesson block with its prediction, worked example and conceptual questions', () => {
    const input = { now: 0, cardsDue: 0, recall: [], dueMistakes: [], exams: [], concepts: [], lessons: [lessonStep({ id: 'l1', title: 'RLC' }, STARTER_LESSON.content, null)!] };
    const plan = planSession(30, input);
    const block = plan.blocks.find((b) => b.kind === 'lesson')!;
    expect(block.pathname).toBe('/lessons/l1');
    expect(block.detail).toMatch(/a prediction, a worked example and 2 conceptual questions/);
    expect(plan.blocks.reduce((s, b) => s + b.minutes, 0)).toBe(30);
    expect(planSession(30, input, new Set(['lesson-l1'])).blocks.some((b) => b.kind === 'lesson')).toBe(false);
  });
});
