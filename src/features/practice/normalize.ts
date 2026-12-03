import { isAssessmentType, type AssessmentType } from './assessment';
import {
  cleanQuestion,
  MAX_OPTIONS,
  MAX_PROMPT,
  MIN_OPTIONS,
  QUESTION_TYPES,
  validateQuestion,
  type AnswerKey,
  type QuestionInput,
  type QuestionType,
} from './model';

/**
 * Validation and repair of AI-generated questions. Pure, so it is unit
 * tested. Anything that cannot be repaired safely is dropped and counted.
 */

/** One question as the generation schema returns it. */
export type GeneratedQuestion = {
  type: string;
  prompt: string;
  options: string[] | null;
  answer: string;
  acceptedAnswers: string[] | null;
  tolerance: number | null;
  language: string | null;
  explanation: string;
  points: number;
  topic: string | null;
  source: string | null;
  /** Present when generating from a blueprint. */
  assessment?: string | null;
};

export type GeneratedExam = { title: string; questions: GeneratedQuestion[] };

export type NormalizeResult = {
  title: string;
  questions: QuestionInput[];
  dropped: number;
  /** Why questions were dropped, one entry per dropped question. */
  reasons: string[];
};

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Material markers look like "[Title, page N]" (see services/ai/material). Returns keys "title|N". */
export function extractMarkers(texts: string[]): Set<string> {
  const out = new Set<string>();
  const re = /\[([^[\]]+?), page (\d+)\]/g;
  for (const t of texts) {
    for (const m of t.matchAll(re)) out.add(`${tidy(m[1]!).toLowerCase()}|${m[2]}`);
  }
  return out;
}

/** Parses "Title, p. 4" / "Title, page 4" / "(Title, p. 4)" into a marker key. */
export function sourceKey(source: string): { key: string; label: string } | null {
  const m = /^\(?\s*(.+?),\s*(?:p\.|pp\.|page|pages)\s*(\d+)(?:\s*[–-]\s*\d+)?\s*\)?$/i.exec(source.trim());
  if (!m) return null;
  const title = tidy(m[1]!.replace(/^\[|\]$/g, ''));
  return { key: `${title.toLowerCase()}|${m[2]}`, label: `${title}, p. ${m[2]}` };
}

/**
 * Removes "(Title, p. N)" citations that do not match a page the model was
 * actually given, so explanations never point at invented pages.
 */
export function scrubCitations(text: string, allowed: Set<string>): string {
  return text
    .replace(/\s*\(([^()]+?,\s*(?:p\.|pp\.|page)\s*\d+(?:\s*[–-]\s*\d+)?)\)/gi, (whole, inner: string) => {
      const parsed = sourceKey(inner);
      return parsed && allowed.has(parsed.key) ? whole : '';
    })
    .trim();
}

/** Strips "A) ", "b. " style labels when every option carries one in order. */
function stripLabels(options: string[]): string[] {
  const re = /^\(?([A-Ja-j])[).:]\s+/;
  const all = options.every((o, i) => {
    const m = re.exec(o);
    return m && m[1]!.toUpperCase().charCodeAt(0) - 65 === i;
  });
  return all ? options.map((o) => o.replace(re, '')) : options;
}

function parseIndexes(answer: string, options: string[]): number[] | null {
  const a = answer.trim();
  const lower = tidy(a).toLowerCase();
  const exact = options.findIndex((o) => tidy(o).toLowerCase() === lower);
  if (/^\[?\s*\d+(\s*,\s*\d+)*\s*\]?$/.test(a)) {
    const indexes = a.replace(/[[\]\s]/g, '').split(',').map(Number);
    // Out of range but equal to an option's text (options "3", "4", "5"; answer "4"): use the text.
    if (indexes.some((i) => i >= options.length) && exact >= 0) return [exact];
    return indexes;
  }
  if (/^[A-Ja-j](\s*[,;&]\s*[A-Ja-j])*$/.test(a) || /^[A-Ja-j](\s+and\s+[A-Ja-j])+$/i.test(a)) {
    return a.match(/\b[A-Ja-j]\b/g)!.map((c) => c.toUpperCase().charCodeAt(0) - 65);
  }
  return exact >= 0 ? [exact] : null;
}

function normalizeChoice(g: GeneratedQuestion): { key: AnswerKey } | { error: string } {
  const raw = Array.isArray(g.options) ? g.options.map((o) => tidy(str(o))) : [];
  const labelled = stripLabels(raw);
  // Dedupe and drop empties while remembering where each original index went.
  const options: string[] = [];
  const map = new Map<number, number>();
  labelled.forEach((o, i) => {
    if (!o) return;
    const existing = options.findIndex((x) => x.toLowerCase() === o.toLowerCase());
    if (existing >= 0) map.set(i, existing);
    else {
      map.set(i, options.length);
      options.push(o);
    }
  });
  if (options.length < MIN_OPTIONS) return { error: 'fewer than two options' };
  if (options.length > MAX_OPTIONS) return { error: 'too many options' };
  const parsed = parseIndexes(str(g.answer), labelled);
  if (!parsed || !parsed.length) return { error: 'answer does not name an option' };
  if (parsed.some((i) => !map.has(i))) return { error: 'answer points outside the options' };
  const correct = [...new Set(parsed.map((i) => map.get(i)!))].sort((a, b) => a - b);
  if (correct.length === options.length && options.length > 2) return { error: 'every option marked correct' };
  return { key: { type: 'multiple_choice', options, correct } };
}

const tolerance = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

function normalizeKey(g: GeneratedQuestion, type: QuestionType): { key: AnswerKey } | { error: string } {
  const answer = str(g.answer).trim();
  switch (type) {
    case 'multiple_choice':
      return normalizeChoice(g);
    case 'true_false': {
      const v = answer.toLowerCase().replace(/[.!]$/, '');
      if (v === 'true' || v === 't') return { key: { type, correct: true } };
      if (v === 'false' || v === 'f') return { key: { type, correct: false } };
      return { error: 'true/false answer is neither true nor false' };
    }
    case 'short_answer': {
      const list = [answer, ...(Array.isArray(g.acceptedAnswers) ? g.acceptedAnswers.map(str) : [])].map((s) => s.trim()).filter(Boolean);
      const accepted: string[] = [];
      for (const a of list) if (!accepted.some((x) => x.toLowerCase() === a.toLowerCase()) && a.length <= 300) accepted.push(a);
      if (!accepted.length) return { error: 'no accepted answer' };
      return { key: { type, accepted: accepted.slice(0, 12), tolerance: tolerance(g.tolerance) } };
    }
    case 'math':
      if (!answer) return { error: 'no expected value' };
      return { key: { type, value: answer, tolerance: tolerance(g.tolerance) } };
    case 'code':
      if (!answer) return { error: 'no reference solution' };
      return { key: { type, reference: answer, language: tidy(str(g.language)).toLowerCase().slice(0, 30) } };
    case 'handwritten':
      if (!answer) return { error: 'no model answer' };
      return { key: { type, model: answer } };
  }
}

function normalizePoints(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return 1;
  return Math.min(20, Math.max(0.5, Math.round(v * 2) / 2));
}

export type AiGradeResult = { questionId: string; points: number; isCorrect: boolean; feedback: string };

/**
 * Keeps AI grades only for questions that were sent, once each, with points
 * clamped to [0, max] and a short feedback text.
 */
export function sanitizeAiGrades(
  data: { results?: unknown } | null | undefined,
  maxPoints: ReadonlyMap<string, number>,
): AiGradeResult[] {
  const list = Array.isArray(data?.results) ? (data!.results as unknown[]) : [];
  const seen = new Set<string>();
  const out: AiGradeResult[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = str(r.questionId);
    const max = maxPoints.get(id);
    if (max == null || seen.has(id)) continue;
    const pts = typeof r.points === 'number' && Number.isFinite(r.points) ? r.points : null;
    if (pts == null) continue;
    seen.add(id);
    const points = Math.round(Math.min(max, Math.max(0, pts)) * 100) / 100;
    out.push({
      questionId: id,
      points,
      // Full marks and "correct" go together; a full-mark answer flagged incorrect keeps the points.
      isCorrect: r.isCorrect === true && points >= max - 1e-9,
      feedback: str(r.feedback).trim().slice(0, 1500),
    });
  }
  return out;
}

/**
 * Validates and repairs a generated exam.
 * @param allowedTypes types the student asked for; others are dropped.
 * @param markers page markers present in the material (see extractMarkers).
 * @param limit maximum number of questions to keep.
 */
export function normalizeGenerated(
  exam: Partial<GeneratedExam> | null | undefined,
  opts: { allowedTypes: readonly QuestionType[]; markers: Set<string>; limit: number; allowedAssessments?: readonly AssessmentType[] },
): NormalizeResult {
  const reasons: string[] = [];
  const questions: QuestionInput[] = [];
  const raw = Array.isArray(exam?.questions) ? exam!.questions : [];
  const allowed = new Set(opts.allowedTypes);

  raw.forEach((g, index) => {
    const n = index + 1;
    if (!g || typeof g !== 'object') {
      reasons.push(`Question ${n}: not a question`);
      return;
    }
    if (questions.length >= opts.limit) {
      reasons.push(`Question ${n}: more than ${opts.limit} questions were returned`);
      return;
    }
    const type = str(g.type) as QuestionType;
    if (!(QUESTION_TYPES as readonly string[]).includes(type) || !allowed.has(type)) {
      reasons.push(`Question ${n}: type "${str(g.type)}" was not requested`);
      return;
    }
    const prompt = str(g.prompt).trim();
    if (!prompt) {
      reasons.push(`Question ${n}: empty question`);
      return;
    }
    if (prompt.length > MAX_PROMPT) {
      reasons.push(`Question ${n}: question too long`);
      return;
    }
    if (questions.some((q) => q.prompt.toLowerCase() === prompt.toLowerCase())) {
      reasons.push(`Question ${n}: duplicate question`);
      return;
    }
    const key = normalizeKey(g, type);
    if ('error' in key) {
      reasons.push(`Question ${n}: ${key.error}`);
      return;
    }
    let explanation = scrubCitations(str(g.explanation).trim().slice(0, 4000), opts.markers);
    const source = g.source ? sourceKey(str(g.source)) : null;
    if (source && opts.markers.has(source.key) && !explanation.toLowerCase().includes(source.label.toLowerCase())) {
      explanation = `${explanation}${explanation ? '\n\n' : ''}Source: ${source.label}`;
    }
    const topic = tidy(str(g.topic)).slice(0, 80) || null;
    const assessment = opts.allowedAssessments && isAssessmentType(g.assessment) && opts.allowedAssessments.includes(g.assessment) ? g.assessment : null;
    const input = cleanQuestion({
      prompt,
      explanation,
      points: normalizePoints(g.points),
      topic,
      key: key.key,
      ...(opts.allowedAssessments ? { assessment } : {}),
    });
    const problem = validateQuestion(input);
    if (problem) {
      reasons.push(`Question ${n}: ${problem.toLowerCase()}`);
      return;
    }
    questions.push(input);
  });

  const title = tidy(str(exam?.title)).slice(0, 160) || 'Practice exam';
  return { title, questions, dropped: reasons.length, reasons };
}
