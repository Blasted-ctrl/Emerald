/**
 * @jest-environment node
 */
import { clampPoints, gradeAnswer, normalizeAnswer, parseNumeric, summarizeGrades } from '@/features/practice/grading';
import {
  cleanQuestion,
  decodeKey,
  encodeChoice,
  encodeKey,
  hasResponse,
  parseChoice,
  validateQuestion,
  type AnswerKey,
} from '@/features/practice/model';

const mcq = (correct: number[], n = 4): AnswerKey => ({
  type: 'multiple_choice',
  options: Array.from({ length: n }, (_, i) => `Option ${i}`),
  correct,
});

describe('parseNumeric', () => {
  it.each([
    ['42', 42],
    ['-3.5', -3.5],
    ['3/4', 0.75],
    ['1.2e-3', 0.0012],
    ['1.2E3', 1200],
    ['1.2 x 10^-3', 0.0012],
    ['1.2×10^3', 1200],
    ['pi', Math.PI],
    ['2pi', 2 * Math.PI],
    ['π/2', Math.PI / 2],
    ['e', Math.E],
    ['sqrt(2)/2', Math.SQRT2 / 2],
    ['$\\frac{3}{4}$', 0.75],
    ['\\frac{\\pi}{4}', Math.PI / 4],
    ['1,5', 1.5],
    ['1,000', 1000],
    ['12,345.5', 12345.5],
    ['−2', -2],
    ['(1+2)*3', 9],
    ['2^10', 1024],
    ['-2^2', -4],
  ])('parses %s', (input, expected) => {
    expect(parseNumeric(input)).toBeCloseTo(expected, 10);
  });

  it.each(['', 'x + 1', '5 m', 'abc', '2 3', '1/0', 'sqrt(-1)', '(1+2', 'exp(1)', '3..4'])('rejects %s', (input) => {
    expect(parseNumeric(input)).toBeNull();
  });
});

describe('normalizeAnswer', () => {
  it('ignores case, accents, punctuation and spacing', () => {
    expect(normalizeAnswer('  Café  au   LAIT! ')).toBe('cafe au lait');
    expect(normalizeAnswer('“Newton’s” law.')).toBe('newtons law');
    expect(normalizeAnswer('well-known')).toBe('well known');
  });
  it('keeps numbers intact', () => {
    expect(normalizeAnswer('-3.5')).toBe('-3.5');
    expect(normalizeAnswer('3/4')).toBe('3/4');
    expect(normalizeAnswer('-5')).not.toBe(normalizeAnswer('5'));
  });
});

describe('gradeAnswer: multiple choice', () => {
  it('single answer is all or nothing', () => {
    expect(gradeAnswer(mcq([2]), 2, '[2]')).toMatchObject({ isCorrect: true, points: 2, needsReview: false });
    expect(gradeAnswer(mcq([2]), 2, '[1]')).toMatchObject({ isCorrect: false, points: 0 });
    expect(gradeAnswer(mcq([2]), 2, '[1,2]')).toMatchObject({ isCorrect: false, points: 0 });
  });

  it('multi-select gives partial credit, wrong picks cancel right ones', () => {
    const key = mcq([0, 2], 5);
    expect(gradeAnswer(key, 4, '[0,2]')).toMatchObject({ isCorrect: true, points: 4 });
    expect(gradeAnswer(key, 4, '[0]')).toMatchObject({ isCorrect: false, points: 2 });
    expect(gradeAnswer(key, 4, '[0,1]')).toMatchObject({ isCorrect: false, points: 0 });
    expect(gradeAnswer(key, 4, '[0,2,3]')).toMatchObject({ isCorrect: false, points: 2 });
    expect(gradeAnswer(key, 4, '[0,1,2,3,4]')).toMatchObject({ isCorrect: false, points: 0 });
  });

  it('ignores out-of-range selections and treats empty as unanswered', () => {
    expect(gradeAnswer(mcq([1]), 1, '[1,9]')).toMatchObject({ isCorrect: true, points: 1 });
    expect(gradeAnswer(mcq([1]), 1, '[]')).toMatchObject({ isCorrect: false, points: 0, needsReview: false, feedback: 'No answer given.' });
    expect(gradeAnswer(mcq([1]), 1, null)).toMatchObject({ points: 0 });
  });
});

describe('gradeAnswer: true/false', () => {
  it('grades both values', () => {
    const key: AnswerKey = { type: 'true_false', correct: false };
    expect(gradeAnswer(key, 1, 'false')).toMatchObject({ isCorrect: true, points: 1 });
    expect(gradeAnswer(key, 1, 'true')).toMatchObject({ isCorrect: false, points: 0 });
  });
});

describe('gradeAnswer: short answer', () => {
  const key: AnswerKey = { type: 'short_answer', accepted: ['Mitochondria', 'the mitochondrion'], tolerance: null };
  it('matches normalised accepted answers', () => {
    expect(gradeAnswer(key, 1, '  mitochondria. ')).toMatchObject({ isCorrect: true, points: 1 });
    expect(gradeAnswer(key, 1, 'The Mitochondrion')).toMatchObject({ isCorrect: true });
  });
  it('leaves non-matching answers for review', () => {
    expect(gradeAnswer(key, 1, 'powerhouse of the cell')).toMatchObject({ isCorrect: null, points: null, needsReview: true });
  });
  it('compares numbers numerically with tolerance', () => {
    const num: AnswerKey = { type: 'short_answer', accepted: ['9.81'], tolerance: 0.01 };
    expect(gradeAnswer(num, 1, '9.8')).toMatchObject({ isCorrect: true });
    expect(gradeAnswer(num, 1, '9.7')).toMatchObject({ needsReview: true });
    const exact: AnswerKey = { type: 'short_answer', accepted: ['0.5'], tolerance: null };
    expect(gradeAnswer(exact, 1, '1/2')).toMatchObject({ isCorrect: true });
  });
});

describe('gradeAnswer: math', () => {
  it('compares values within an absolute tolerance', () => {
    const key: AnswerKey = { type: 'math', value: '3/4', tolerance: null };
    expect(gradeAnswer(key, 3, '0.75')).toMatchObject({ isCorrect: true, points: 3 });
    expect(gradeAnswer(key, 3, '0.7501')).toMatchObject({ isCorrect: false, points: 0, needsReview: false });
    const tol: AnswerKey = { type: 'math', value: 'pi', tolerance: 0.01 };
    expect(gradeAnswer(tol, 2, '3.14')).toMatchObject({ isCorrect: true });
    expect(gradeAnswer(tol, 2, '3.1')).toMatchObject({ isCorrect: false });
  });
  it('sends expressions to review', () => {
    expect(gradeAnswer({ type: 'math', value: 'x^2/2 + C', tolerance: null }, 2, 'x^2/2+C')).toMatchObject({ needsReview: true, points: null });
    expect(gradeAnswer({ type: 'math', value: '2', tolerance: null }, 2, '2 meters')).toMatchObject({ needsReview: true });
  });
});

describe('gradeAnswer: code and handwritten', () => {
  it('always need review unless empty', () => {
    expect(gradeAnswer({ type: 'code', reference: 'print(1)', language: 'python' }, 5, 'print(1)')).toMatchObject({ needsReview: true, points: null });
    expect(gradeAnswer({ type: 'code', reference: 'x', language: '' }, 5, '   ')).toMatchObject({ needsReview: false, points: 0 });
    const ink = JSON.stringify({ v: 1, width: 1000, height: 620, strokes: [{ tool: 'pen', color: '#000', width: 3, points: 'AQAAAAAA' }] });
    expect(gradeAnswer({ type: 'handwritten', model: 'proof' }, 4, ink)).toMatchObject({ needsReview: true });
    const empty = JSON.stringify({ v: 1, width: 1000, height: 620, strokes: [] });
    expect(gradeAnswer({ type: 'handwritten', model: 'proof' }, 4, empty)).toMatchObject({ needsReview: false, points: 0 });
  });
});

describe('helpers', () => {
  it('clamps points', () => {
    expect(clampPoints(7, 5)).toBe(5);
    expect(clampPoints(-1, 5)).toBe(0);
    expect(clampPoints(Number.NaN, 5)).toBe(0);
    expect(clampPoints(2.345, 5)).toBe(2.35);
  });
  it('summarises grades with pending answers', () => {
    expect(summarizeGrades([{ points: 1, maxPoints: 1 }, { points: null, maxPoints: 2 }, { points: 0.5, maxPoints: 1 }])).toEqual({
      score: 1.5,
      max: 4,
      pending: 1,
    });
  });
  it('round-trips answer keys through storage', () => {
    const keys: AnswerKey[] = [
      mcq([3, 1]),
      { type: 'true_false', correct: true },
      { type: 'short_answer', accepted: ['a', 'b'], tolerance: 0.5 },
      { type: 'math', value: '2pi', tolerance: null },
      { type: 'code', reference: 'def f(): pass', language: 'python' },
      { type: 'handwritten', model: 'Draw it' },
    ];
    for (const key of keys) {
      const decoded = decodeKey(encodeKey(key));
      if (key.type === 'multiple_choice') expect(decoded).toEqual({ ...key, correct: [1, 3] });
      else expect(decoded).toEqual(key);
    }
  });
  it('decodes malformed rows without throwing', () => {
    expect(decodeKey({ type: 'multiple_choice', options: 'nope', answer: '[9]', tolerance: null, language: null })).toEqual({
      type: 'multiple_choice',
      options: [],
      correct: [],
    });
    expect(decodeKey({ type: 'short_answer', options: null, answer: 'plain', tolerance: null, language: null })).toMatchObject({ accepted: ['plain'] });
  });
  it('encodes choices and detects responses', () => {
    expect(encodeChoice([2, 0, 2])).toBe('[0,2]');
    expect(encodeChoice([])).toBeNull();
    expect(parseChoice('[1,"x",-1]')).toEqual([1]);
    expect(parseChoice('2')).toEqual([2]);
    expect(hasResponse({ type: 'true_false', correct: true }, ' ')).toBe(false);
  });
  it('validates questions', () => {
    const base = { prompt: 'Q?', explanation: '', points: 1, topic: null };
    expect(validateQuestion({ ...base, key: mcq([]) })).toMatch(/correct option/);
    expect(validateQuestion({ ...base, key: { type: 'multiple_choice', options: ['a', 'A'], correct: [0] } })).toMatch(/same/);
    expect(validateQuestion({ ...base, prompt: ' ', key: mcq([0]) })).toMatch(/Write/);
    expect(validateQuestion({ ...base, points: 0, key: mcq([0]) })).toMatch(/Points/);
    expect(validateQuestion({ ...base, key: { type: 'math', value: '1', tolerance: -1 } })).toMatch(/Tolerance/);
    expect(validateQuestion(cleanQuestion({ ...base, key: { type: 'short_answer', accepted: [' ', ' x '], tolerance: null } }))).toBeNull();
  });
});
