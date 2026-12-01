import { hasResponse, parseChoice, type AnswerKey } from './model';

/**
 * Deterministic grading. Pure: no database, no network.
 *
 * - Multiple choice, single answer: all or nothing.
 * - Multiple choice, several answers ("select all that apply"): partial
 *   credit = max(0, (correct picks - wrong picks) / number of correct options)
 *   x points. A wrong pick cancels a right one, so selecting everything earns
 *   nothing. Only an exact match counts as correct.
 * - True or false: all or nothing.
 * - Short answer: matches any accepted answer after normalising case,
 *   accents, punctuation and whitespace; when both sides are numbers they are
 *   compared numerically (with the question's tolerance). No match means the
 *   answer may still be right in other words, so it is left for review.
 * - Maths: numbers, fractions (3/4), scientific notation (1.2e-3, 1.2x10^-3)
 *   and constants (pi, e) are evaluated and compared within the tolerance.
 *   Anything that is not a plain numeric value needs review.
 * - Code and handwritten answers always need review (AI or manual).
 * An empty answer earns 0 and needs no review.
 */
export type Grade = {
  /** null while the answer still needs review. */
  isCorrect: boolean | null;
  points: number | null;
  needsReview: boolean;
  feedback: string;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

const review = (feedback: string): Grade => ({ isCorrect: null, points: null, needsReview: true, feedback });

export function gradeAnswer(key: AnswerKey, maxPoints: number, response: string | null): Grade {
  if (!hasResponse(key, response)) return { isCorrect: false, points: 0, needsReview: false, feedback: 'No answer given.' };
  const text = response!.trim();
  switch (key.type) {
    case 'multiple_choice':
      return gradeChoice(key, maxPoints, parseChoice(text));
    case 'true_false': {
      const given = text.toLowerCase() === 'true';
      const ok = given === key.correct;
      return { isCorrect: ok, points: ok ? maxPoints : 0, needsReview: false, feedback: ok ? 'Correct.' : `The statement is ${key.correct ? 'true' : 'false'}.` };
    }
    case 'short_answer':
      return gradeShort(key.accepted, key.tolerance, maxPoints, text);
    case 'math':
      return gradeMath(key.value, key.tolerance, maxPoints, text);
    case 'code':
      return review('Code answers are graded by AI or by you.');
    case 'handwritten':
      return review('Handwritten answers are graded by AI or by you.');
  }
}

function gradeChoice(key: Extract<AnswerKey, { type: 'multiple_choice' }>, maxPoints: number, selected: number[]): Grade {
  const correct = new Set(key.correct);
  const picked = new Set(selected.filter((i) => i < key.options.length));
  if (!correct.size) return review('This question has no correct option set.');
  const right = [...picked].filter((i) => correct.has(i)).length;
  const wrong = picked.size - right;
  const exact = wrong === 0 && right === correct.size;
  if (correct.size === 1) {
    return { isCorrect: exact, points: exact ? maxPoints : 0, needsReview: false, feedback: exact ? 'Correct.' : 'Not the correct option.' };
  }
  const fraction = Math.max(0, (right - wrong) / correct.size);
  const points = round2(fraction * maxPoints);
  return {
    isCorrect: exact,
    points,
    needsReview: false,
    feedback: exact
      ? 'Correct.'
      : `${right} of ${correct.size} correct option${correct.size === 1 ? '' : 's'} selected${wrong ? `, ${wrong} wrong` : ''}.`,
  };
}

const isDigit = (c: string | undefined) => c != null && c >= '0' && c <= '9';
/** Letters of cased scripts, plus CJK and other scripts above U+2E80. */
const isLetter = (c: string | undefined) => c != null && (c.toLowerCase() !== c.toUpperCase() || c.charCodeAt(0) >= 0x2e80);
const isAlnum = (c: string | undefined) => isDigit(c) || isLetter(c);

/**
 * Lower-case, strip accents, punctuation and extra whitespace. Keeps decimal
 * points and signs of numbers ("-3.5"), fractions ("3/4") and letters of any
 * script. Hyphenated words compare equal to spaced ones.
 */
export function normalizeAnswer(s: string): string {
  const src = s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[‘’“”'"`]/g, '');
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    const prev = src[i - 1];
    const next = src[i + 1];
    if (isAlnum(c)) out += c;
    else if ((c === '.' || c === ',') && isDigit(prev) && isDigit(next)) out += c;
    else if ((c === '-' || c === '+') && isDigit(next) && !isLetter(prev)) out += c;
    else if (c === '/' && isAlnum(prev) && isAlnum(next)) out += c;
    else out += ' ';
  }
  return out.replace(/\s+/g, ' ').trim();
}

function withinTolerance(given: number, expected: number, tolerance: number | null): boolean {
  const tol = tolerance != null && tolerance >= 0 ? tolerance : 1e-9 * Math.max(1, Math.abs(expected));
  return Math.abs(given - expected) <= tol + 1e-12;
}

function gradeShort(accepted: string[], tolerance: number | null, maxPoints: number, text: string): Grade {
  const given = normalizeAnswer(text);
  const givenNumber = parseNumeric(text);
  for (const a of accepted) {
    if (!a.trim()) continue;
    if (normalizeAnswer(a) === given && given) return { isCorrect: true, points: maxPoints, needsReview: false, feedback: 'Matches an accepted answer.' };
    const expected = parseNumeric(a);
    if (expected != null && givenNumber != null && withinTolerance(givenNumber, expected, tolerance)) {
      return { isCorrect: true, points: maxPoints, needsReview: false, feedback: 'Matches an accepted answer.' };
    }
  }
  return review('Did not match an accepted answer exactly; it needs review.');
}

function gradeMath(expectedText: string, tolerance: number | null, maxPoints: number, text: string): Grade {
  const expected = parseNumeric(expectedText);
  if (expected == null) return review('The expected answer is an expression; it needs review.');
  const given = parseNumeric(text);
  if (given == null) return review('Your answer is not a plain number; it needs review.');
  const ok = withinTolerance(given, expected, tolerance);
  return {
    isCorrect: ok,
    points: ok ? maxPoints : 0,
    needsReview: false,
    feedback: ok ? 'Correct value.' : `Expected ${expectedText}${tolerance != null ? ` (within ${tolerance})` : ''}.`,
  };
}

// ---------------------------------------------------------------------------
// Numeric parsing: a tiny evaluator for constant expressions. No variables,
// no function calls except sqrt, so "x + 1" or "5 m" are rejected (null).

type Token = { kind: 'num'; value: number; literal: boolean } | { kind: 'op'; value: string };

const CONSTANTS: Record<string, number> = { pi: Math.PI, 'π': Math.PI, e: Math.E };

function tokenize(input: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  const s = input;
  while (i < s.length) {
    const c = s[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const num = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(s.slice(i));
    if (num) {
      tokens.push({ kind: 'num', value: Number(num[0]), literal: true });
      i += num[0].length;
      continue;
    }
    if ('+-*/^()'.includes(c)) {
      tokens.push({ kind: 'op', value: c });
      i++;
      continue;
    }
    const word = /^(sqrt|pi|π|e)/.exec(s.slice(i));
    if (word) {
      const w = word[0];
      if (w === 'sqrt') tokens.push({ kind: 'op', value: 'sqrt' });
      else tokens.push({ kind: 'num', value: CONSTANTS[w]!, literal: false });
      i += w.length;
      continue;
    }
    return null;
  }
  return tokens;
}

/** Recursive descent: expr = term (('+'|'-') term)*, term = unary (('*'|'/'|implicit) unary)*, unary = '-'? power, power = atom ('^' unary)? */
function evaluate(tokens: Token[]): number | null {
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (v: string) => {
    const t = peek();
    return t?.kind === 'op' && t.value === v;
  };

  function atom(): number | null {
    const t = peek();
    if (!t) return null;
    if (t.kind === 'num') {
      pos++;
      return t.value;
    }
    if (t.value === '(') {
      pos++;
      const v = expr();
      if (v == null || !isOp(')')) return null;
      pos++;
      return v;
    }
    if (t.value === 'sqrt') {
      pos++;
      const v = power();
      return v == null || v < 0 ? null : Math.sqrt(v);
    }
    return null;
  }

  function power(): number | null {
    const base = atom();
    if (base == null) return null;
    if (isOp('^')) {
      pos++;
      const exp = unary();
      return exp == null ? null : Math.pow(base, exp);
    }
    return base;
  }

  function unary(): number | null {
    if (isOp('-')) {
      pos++;
      const v = unary();
      return v == null ? null : -v;
    }
    if (isOp('+')) {
      pos++;
      return unary();
    }
    return power();
  }

  function term(): number | null {
    let v = unary();
    while (v != null) {
      const t = peek();
      if (t?.kind === 'op' && (t.value === '*' || t.value === '/')) {
        pos++;
        const r = unary();
        if (r == null) return null;
        v = t.value === '*' ? v * r : v / r;
      } else if (t && (t.kind === 'num' ? !t.literal : t.value === '(' || t.value === 'sqrt')) {
        // Implicit multiplication: 2pi, 3(4), 2sqrt(2)
        const r = power();
        if (r == null) return null;
        v *= r;
      } else break;
    }
    return v;
  }

  function expr(): number | null {
    let v = term();
    while (v != null && (isOp('+') || isOp('-'))) {
      const op = peek()!.value;
      pos++;
      const r = term();
      if (r == null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }

  const result = expr();
  if (result == null || pos !== tokens.length || !Number.isFinite(result)) return null;
  return result;
}

/**
 * Parses a numeric answer: "0.75", "3/4", "-1.2e-3", "1.2 x 10^-3", "2pi",
 * "sqrt(2)/2", "1,5" (decimal comma), "1,000" (thousands), "$\frac{3}{4}$".
 * Returns null for anything with variables, units or words.
 */
export function parseNumeric(raw: string): number | null {
  let s = raw.trim();
  if (!s || s.length > 120) return null;
  // Strip inline math delimiters and simple LaTeX.
  s = s.replace(/^\$+|\$+$/g, '').replace(/^\\\(|\\\)$/g, '').trim();
  s = s
    .replace(/\\d?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt($1)')
    .replace(/\\pi/g, 'pi')
    .replace(/\\(cdot|times)/g, '*')
    .replace(/\\left|\\right/g, '')
    .replace(/[{}]/g, (b) => (b === '{' ? '(' : ')'));
  s = s.replace(/[−–]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/');
  // "1.2 x 10^-3" (x between a number and 10)
  s = s.replace(/(\d)\s*[xX]\s*(?=10\s*\^)/g, '$1*');
  // Thousands separators, then a single decimal comma.
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^[+-]?\d+,\d+$/.test(s)) s = s.replace(',', '.');
  s = s.toLowerCase();
  const tokens = tokenize(s);
  if (!tokens || !tokens.length) return null;
  return evaluate(tokens);
}

/** Clamps an AI or manual score into [0, max] with two decimals. */
export function clampPoints(points: number, max: number): number {
  if (!Number.isFinite(points)) return 0;
  return round2(Math.min(Math.max(0, points), Math.max(0, max)));
}

/** Total score over graded answers, plus how many are still pending. */
export function summarizeGrades(items: { points: number | null; maxPoints: number }[]): { score: number; max: number; pending: number } {
  let score = 0;
  let max = 0;
  let pending = 0;
  for (const it of items) {
    max += it.maxPoints;
    if (it.points == null) pending++;
    else score += it.points;
  }
  return { score: round2(score), max: round2(max), pending };
}
