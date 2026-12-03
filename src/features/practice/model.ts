import type { ID } from '@/types/models';

import type { AssessmentType } from './assessment';

/**
 * Practice exam model and the storage format of questions and responses.
 *
 * Questions live in the `questions` table. What `options`, `answer`,
 * `tolerance` and `language` hold depends on the type:
 *
 * | type            | options                  | answer                                   | other            |
 * |-----------------|--------------------------|------------------------------------------|------------------|
 * | multiple_choice | JSON string[] (2-10)     | JSON number[]: 0-based correct indexes   |                  |
 * | true_false      | NULL                     | 'true' or 'false'                        |                  |
 * | short_answer    | NULL                     | JSON string[]: accepted answers (1+)     | tolerance (opt.) |
 * | math            | NULL                     | expected value or expression (text)      | tolerance (opt.) |
 * | code            | NULL                     | reference solution (text)                | language         |
 * | handwritten     | NULL                     | model answer / marking notes (text)      |                  |
 *
 * - Multiple choice with exactly one correct index is single-select; with more
 *   it is multi-select ("select all that apply").
 * - `tolerance` is an ABSOLUTE difference: |response - expected| <= tolerance.
 *   When it is NULL a tiny relative tolerance (1e-9) absorbs float noise, so
 *   in practice the values must match exactly.
 * - A math answer that is not a plain number (for example `x^2 + C`) cannot
 *   be checked deterministically; such questions are graded by AI or by hand.
 *
 * Responses (`attempt_answers.response`) use:
 * - multiple_choice: JSON number[] of the selected indexes
 * - true_false: 'true' or 'false'
 * - short_answer, math, code: the typed text
 * - handwritten: JSON {@link HandwrittenResponse}
 * A cleared answer is stored as NULL.
 */

export const QUESTION_TYPES = ['multiple_choice', 'true_false', 'short_answer', 'math', 'code', 'handwritten'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  multiple_choice: 'Multiple choice',
  true_false: 'True or false',
  short_answer: 'Short answer',
  math: 'Maths',
  code: 'Code',
  handwritten: 'Handwritten',
};

export type AnswerKey =
  | { type: 'multiple_choice'; options: string[]; correct: number[] }
  | { type: 'true_false'; correct: boolean }
  | { type: 'short_answer'; accepted: string[]; tolerance: number | null }
  | { type: 'math'; value: string; tolerance: number | null }
  | { type: 'code'; reference: string; language: string }
  | { type: 'handwritten'; model: string };

export type Question = {
  id: ID;
  examId: ID;
  position: number;
  prompt: string;
  explanation: string;
  points: number;
  topic: string | null;
  key: AnswerKey;
  /** What the question asks the student to do (see ./assessment); null or missing when not set. */
  assessment?: AssessmentType | null;
};

export type QuestionInput = {
  prompt: string;
  explanation: string;
  points: number;
  topic: string | null;
  key: AnswerKey;
  /** Left out (undefined) keeps the stored value on update; null clears it. */
  assessment?: AssessmentType | null;
};

export type Difficulty = 'easy' | 'medium' | 'hard' | 'mixed';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard', 'mixed'];

export type AttemptMode = 'practice' | 'simulation';
export type Grader = 'auto' | 'ai' | 'manual';

/** Handwritten responses: strokes in a 1000-unit-wide box, points base64-encoded with ink/encoding. */
export type HandwrittenResponse = {
  v: 1;
  width: number;
  height: number;
  strokes: { tool: 'pen'; color: string; width: number; points: string }[];
};

export const MAX_OPTIONS = 10;
export const MIN_OPTIONS = 2;
export const MAX_PROMPT = 6000;
export const MAX_POINTS = 100;

/** Stored columns for an answer key. */
export type EncodedKey = {
  type: QuestionType;
  options: string | null;
  answer: string | null;
  tolerance: number | null;
  language: string | null;
};

export function encodeKey(key: AnswerKey): EncodedKey {
  switch (key.type) {
    case 'multiple_choice':
      return {
        type: key.type,
        options: JSON.stringify(key.options),
        answer: JSON.stringify([...new Set(key.correct)].sort((a, b) => a - b)),
        tolerance: null,
        language: null,
      };
    case 'true_false':
      return { type: key.type, options: null, answer: key.correct ? 'true' : 'false', tolerance: null, language: null };
    case 'short_answer':
      return { type: key.type, options: null, answer: JSON.stringify(key.accepted), tolerance: key.tolerance, language: null };
    case 'math':
      return { type: key.type, options: null, answer: key.value, tolerance: key.tolerance, language: null };
    case 'code':
      return { type: key.type, options: null, answer: key.reference, tolerance: null, language: key.language || null };
    case 'handwritten':
      return { type: key.type, options: null, answer: key.model, tolerance: null, language: null };
  }
}

function parseJson(raw: string | null): unknown {
  if (raw == null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Reads stored columns back into a typed key. Malformed data degrades to empty values, never throws. */
export function decodeKey(row: EncodedKey): AnswerKey {
  switch (row.type) {
    case 'multiple_choice': {
      const options = parseJson(row.options);
      const answer = parseJson(row.answer);
      const list = isStringArray(options) ? options : [];
      const correct = (Array.isArray(answer) ? answer : typeof answer === 'number' ? [answer] : []).filter(
        (n): n is number => Number.isInteger(n) && n >= 0 && n < list.length,
      );
      return { type: 'multiple_choice', options: list, correct };
    }
    case 'true_false':
      return { type: 'true_false', correct: (row.answer ?? '').trim().toLowerCase() === 'true' };
    case 'short_answer': {
      const parsed = parseJson(row.answer);
      const accepted = isStringArray(parsed) ? parsed : row.answer ? [row.answer] : [];
      return { type: 'short_answer', accepted, tolerance: row.tolerance };
    }
    case 'math':
      return { type: 'math', value: row.answer ?? '', tolerance: row.tolerance };
    case 'code':
      return { type: 'code', reference: row.answer ?? '', language: row.language ?? '' };
    case 'handwritten':
    default:
      return { type: 'handwritten', model: row.answer ?? '' };
  }
}

export function emptyKey(type: QuestionType): AnswerKey {
  switch (type) {
    case 'multiple_choice':
      return { type, options: ['', ''], correct: [] };
    case 'true_false':
      return { type, correct: true };
    case 'short_answer':
      return { type, accepted: [''], tolerance: null };
    case 'math':
      return { type, value: '', tolerance: null };
    case 'code':
      return { type, reference: '', language: '' };
    case 'handwritten':
      return { type, model: '' };
  }
}

/** Returns a problem description, or null when the question can be saved. */
export function validateQuestion(input: QuestionInput): string | null {
  const prompt = input.prompt.trim();
  if (!prompt) return 'Write the question';
  if (prompt.length > MAX_PROMPT) return `Keep the question under ${MAX_PROMPT} characters`;
  if (!Number.isFinite(input.points) || input.points <= 0) return 'Points must be more than 0';
  if (input.points > MAX_POINTS) return `Points can be at most ${MAX_POINTS}`;
  const key = input.key;
  switch (key.type) {
    case 'multiple_choice': {
      const filled = key.options.map((o) => o.trim());
      if (filled.length < MIN_OPTIONS) return `Add at least ${MIN_OPTIONS} options`;
      if (filled.length > MAX_OPTIONS) return `Use at most ${MAX_OPTIONS} options`;
      if (filled.some((o) => !o)) return 'Fill in every option or remove the empty ones';
      if (new Set(filled.map((o) => o.toLowerCase())).size !== filled.length) return 'Two options are the same';
      if (!key.correct.length) return 'Mark at least one correct option';
      if (key.correct.some((i) => !Number.isInteger(i) || i < 0 || i >= filled.length)) return 'A correct option no longer exists';
      return null;
    }
    case 'true_false':
      return null;
    case 'short_answer':
      if (!key.accepted.some((a) => a.trim())) return 'Add at least one accepted answer';
      if (key.tolerance != null && (!Number.isFinite(key.tolerance) || key.tolerance < 0)) return 'Tolerance must be 0 or more';
      return null;
    case 'math':
      if (!key.value.trim()) return 'Enter the expected answer';
      if (key.tolerance != null && (!Number.isFinite(key.tolerance) || key.tolerance < 0)) return 'Tolerance must be 0 or more';
      return null;
    case 'code':
      if (!key.reference.trim()) return 'Add a reference solution';
      return null;
    case 'handwritten':
      if (!key.model.trim()) return 'Add a model answer or marking notes';
      return null;
  }
}

/** Trims text and drops empty options/accepted answers before saving. */
export function cleanQuestion(input: QuestionInput): QuestionInput {
  const key = input.key;
  let cleaned: AnswerKey = key;
  if (key.type === 'multiple_choice') cleaned = { ...key, options: key.options.map((o) => o.trim()) };
  else if (key.type === 'short_answer') cleaned = { ...key, accepted: [...new Set(key.accepted.map((a) => a.trim()).filter(Boolean))] };
  else if (key.type === 'math') cleaned = { ...key, value: key.value.trim() };
  else if (key.type === 'code') cleaned = { ...key, language: key.language.trim().toLowerCase() };
  else if (key.type === 'handwritten') cleaned = { ...key, model: key.model.trim() };
  return {
    prompt: input.prompt.trim(),
    explanation: input.explanation.trim(),
    points: Math.round(input.points * 100) / 100,
    topic: input.topic?.trim() || null,
    key: cleaned,
    ...(input.assessment !== undefined ? { assessment: input.assessment } : {}),
  };
}

/** Human-readable correct answer for results and review. */
export function describeKey(key: AnswerKey): string {
  switch (key.type) {
    case 'multiple_choice':
      return key.correct.map((i) => `${optionLetter(i)}. ${key.options[i] ?? ''}`).join('\n');
    case 'true_false':
      return key.correct ? 'True' : 'False';
    case 'short_answer':
      return key.accepted.join('  or  ');
    case 'math':
      return key.tolerance != null ? `${key.value}  (within ${key.tolerance})` : key.value;
    case 'code':
      return key.reference;
    case 'handwritten':
      return key.model;
  }
}

export function optionLetter(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

export function isMultiSelect(key: AnswerKey): boolean {
  return key.type === 'multiple_choice' && key.correct.length > 1;
}

/** Parses a stored multiple-choice response. */
export function parseChoice(response: string | null): number[] {
  const v = parseJson(response);
  if (Array.isArray(v)) return v.filter((n): n is number => Number.isInteger(n) && n >= 0);
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0) return [v];
  return [];
}

export function encodeChoice(selected: number[]): string | null {
  return selected.length ? JSON.stringify([...new Set(selected)].sort((a, b) => a - b)) : null;
}

export function parseHandwriting(response: string | null): HandwrittenResponse | null {
  const v = parseJson(response) as Partial<HandwrittenResponse> | null;
  if (!v || v.v !== 1 || !Array.isArray(v.strokes) || typeof v.width !== 'number' || typeof v.height !== 'number') return null;
  return {
    v: 1,
    width: v.width,
    height: v.height,
    strokes: v.strokes.filter((s) => s && typeof s.points === 'string' && typeof s.width === 'number' && typeof s.color === 'string'),
  };
}

/** True when the response contains something to grade. */
export function hasResponse(key: AnswerKey, response: string | null): boolean {
  if (response == null || !response.trim()) return false;
  if (key.type === 'multiple_choice') return parseChoice(response).length > 0;
  if (key.type === 'handwritten') return (parseHandwriting(response)?.strokes.length ?? 0) > 0;
  return true;
}

export function percent(score: number | null, max: number | null): number | null {
  if (score == null || !max) return null;
  return Math.round((score / max) * 1000) / 10;
}

export function formatPoints(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}
