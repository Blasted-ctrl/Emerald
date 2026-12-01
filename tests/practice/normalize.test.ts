/**
 * @jest-environment node
 */
import {
  extractMarkers,
  normalizeGenerated,
  sanitizeAiGrades,
  scrubCitations,
  sourceKey,
  type GeneratedQuestion,
} from '@/features/practice/normalize';
import { QUESTION_TYPES } from '@/features/practice/model';

const q = (over: Partial<GeneratedQuestion>): GeneratedQuestion => ({
  type: 'multiple_choice',
  prompt: 'What is 2 + 2?',
  options: ['3', '4', '5'],
  answer: '1',
  acceptedAnswers: null,
  tolerance: null,
  language: null,
  explanation: 'Basic addition.',
  points: 1,
  topic: 'Arithmetic',
  source: null,
  ...over,
});

const markers = extractMarkers(['Study material:\n\n[Lecture 3, page 4]\ntext\n\n[Lecture 3, page 5]\nmore', '[Notes, page 2] (handwritten notebook page)']);
const run = (questions: unknown[], over: Partial<Parameters<typeof normalizeGenerated>[1]> = {}) =>
  normalizeGenerated({ title: 'Exam', questions: questions as GeneratedQuestion[] }, { allowedTypes: QUESTION_TYPES, markers, limit: 40, ...over });

describe('extractMarkers and citations', () => {
  it('collects page markers from material text', () => {
    expect([...markers].sort()).toEqual(['lecture 3|4', 'lecture 3|5', 'notes|2']);
  });
  it('parses sources in several forms', () => {
    expect(sourceKey('Lecture 3, p. 4')).toEqual({ key: 'lecture 3|4', label: 'Lecture 3, p. 4' });
    expect(sourceKey('(Lecture 3, page 5)')?.key).toBe('lecture 3|5');
    expect(sourceKey('Chapter 2')).toBeNull();
  });
  it('removes citations of pages that were not provided', () => {
    expect(scrubCitations('As shown (Lecture 3, p. 4) and (Lecture 3, p. 99).', markers)).toBe('As shown (Lecture 3, p. 4) and.');
    expect(scrubCitations('See (Book, p. 1).', new Set())).toBe('See.');
  });
});

describe('normalizeGenerated', () => {
  it('keeps valid questions of every type', () => {
    const r = run([
      q({}),
      q({ type: 'true_false', options: null, answer: 'False', prompt: 'The sun is cold' }),
      q({ type: 'short_answer', options: null, answer: 'Paris', acceptedAnswers: ['paris', 'Paris, France'], prompt: 'Capital of France?' }),
      q({ type: 'math', options: null, answer: '3/4', tolerance: 0.01, prompt: 'Compute $3 \\div 4$' }),
      q({ type: 'code', options: null, answer: 'def f(): return 1', language: ' Python ', prompt: 'Write f' }),
      q({ type: 'handwritten', options: null, answer: 'Proof by induction...', prompt: 'Prove it' }),
    ]);
    expect(r.dropped).toBe(0);
    expect(r.questions.map((x) => x.key)).toEqual([
      { type: 'multiple_choice', options: ['3', '4', '5'], correct: [1] },
      { type: 'true_false', correct: false },
      { type: 'short_answer', accepted: ['Paris', 'Paris, France'], tolerance: null },
      { type: 'math', value: '3/4', tolerance: 0.01 },
      { type: 'code', reference: 'def f(): return 1', language: 'python' },
      { type: 'handwritten', model: 'Proof by induction...' },
    ]);
  });

  it('repairs multiple choice answers given as letters, text, lists and labelled options', () => {
    const r = run([
      q({ answer: 'B' }),
      q({ prompt: 'p2', answer: '4' }),
      q({ prompt: 'p3', answer: '0, 2', options: ['A. x', 'B. y', 'C. z'] }),
      q({ prompt: 'p4', answer: '[1]', options: ['x', 'y', 'x', ''] }),
      q({ prompt: 'p5', answer: 'A and C', options: ['a', 'b', 'c', 'd'] }),
    ]);
    expect(r.dropped).toBe(0);
    expect(r.questions.map((x) => x.key)).toEqual([
      { type: 'multiple_choice', options: ['3', '4', '5'], correct: [1] },
      // "4" is out of range as an index but is the text of option 2.
      { type: 'multiple_choice', options: ['3', '4', '5'], correct: [1] },
      { type: 'multiple_choice', options: ['x', 'y', 'z'], correct: [0, 2] },
      { type: 'multiple_choice', options: ['x', 'y'], correct: [1] },
      { type: 'multiple_choice', options: ['a', 'b', 'c', 'd'], correct: [0, 2] },
    ]);
  });

  it('drops questions that cannot be repaired and explains why', () => {
    const r = run([
      q({ answer: '7' }), // index out of range
      q({ prompt: 'one option', options: ['only'] }),
      q({ prompt: 'all correct', answer: '0,1,2' }),
      q({ prompt: 'tf', type: 'true_false', options: null, answer: 'maybe' }),
      q({ prompt: ' ', answer: '1' }),
      q({ prompt: 'no accepted', type: 'short_answer', options: null, answer: ' ', acceptedAnswers: [] }),
      q({ prompt: 'bad type', type: 'essay' }),
      q({ prompt: 'math', type: 'math', options: null, answer: '' }),
      null,
      q({ prompt: 'What is 2 + 2?' }),
      q({ prompt: 'what is 2 + 2?' }), // duplicate
    ]);
    expect(r.questions).toHaveLength(1);
    expect(r.dropped).toBe(10);
    expect(r.reasons.join('\n')).toMatch(/outside the options/);
    expect(r.reasons.join('\n')).toMatch(/fewer than two options/);
    expect(r.reasons.join('\n')).toMatch(/every option/);
    expect(r.reasons.join('\n')).toMatch(/duplicate/);
    expect(r.reasons.join('\n')).toMatch(/"essay" was not requested/);
  });

  it('drops types that were not requested and respects the limit', () => {
    const r = run([q({}), q({ prompt: 'tf', type: 'true_false', options: null, answer: 'true' }), q({ prompt: 'x' })], {
      allowedTypes: ['multiple_choice'],
      limit: 1,
    });
    expect(r.questions).toHaveLength(1);
    expect(r.dropped).toBe(2);
  });

  it('normalises points, topic, title and sources', () => {
    const r = normalizeGenerated(
      {
        title: '   ',
        questions: [
          q({ points: 0, topic: '  ', source: 'Lecture 3, p. 4' }),
          q({ prompt: 'b', points: 2.3, source: 'Lecture 3, p. 42', explanation: 'Wrong cite (Lecture 3, p. 42).' }),
          q({ prompt: 'c', points: 500 }),
        ],
      },
      { allowedTypes: QUESTION_TYPES, markers, limit: 10 },
    );
    expect(r.title).toBe('Practice exam');
    expect(r.questions.map((x) => x.points)).toEqual([1, 2.5, 20]);
    expect(r.questions[0]).toMatchObject({ topic: null, explanation: 'Basic addition.\n\nSource: Lecture 3, p. 4' });
    expect(r.questions[1]!.explanation).toBe('Wrong cite.');
  });

  it('handles a missing or malformed response', () => {
    expect(normalizeGenerated(null, { allowedTypes: QUESTION_TYPES, markers, limit: 5 })).toMatchObject({ questions: [], dropped: 0 });
    expect(normalizeGenerated({ title: 'x', questions: 'nope' as never }, { allowedTypes: QUESTION_TYPES, markers, limit: 5 }).questions).toEqual([]);
  });
});

describe('sanitizeAiGrades', () => {
  it('keeps known questions once, clamps points and ties correctness to full marks', () => {
    const max = new Map([
      ['a', 2],
      ['b', 4],
      ['c', 1],
    ]);
    const out = sanitizeAiGrades(
      {
        results: [
          { questionId: 'a', points: 5, isCorrect: true, feedback: ' Great ' },
          { questionId: 'a', points: 0, isCorrect: false, feedback: 'dup' },
          { questionId: 'b', points: 2, isCorrect: true, feedback: 'Half' },
          { questionId: 'c', points: Number.NaN, isCorrect: true, feedback: '' },
          { questionId: 'zzz', points: 1, isCorrect: true, feedback: '' },
          'junk',
        ],
      },
      max,
    );
    expect(out).toEqual([
      { questionId: 'a', points: 2, isCorrect: true, feedback: 'Great' },
      { questionId: 'b', points: 2, isCorrect: false, feedback: 'Half' },
    ]);
    expect(sanitizeAiGrades(null, max)).toEqual([]);
  });
});
