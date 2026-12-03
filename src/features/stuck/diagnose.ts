import type { ErrorType } from '@/features/knowledge/model/types';

/**
 * Why am I stuck: an offline diagnosis that asks one question at a time and
 * stops at the first obstacle found. The order follows how a problem is
 * worked: understand it, read its notation, know the goal, have the
 * background, find a strategy, represent it, carry it out, check the result,
 * and finally whether it differs from the examples seen.
 *
 * "Not sure" counts as finding the obstacle: being unsure is the gap.
 */
export type StuckCause =
  | 'comprehension'
  | 'notation'
  | 'objective'
  | 'prerequisite'
  | 'strategy'
  | 'representation'
  | 'calculation'
  | 'interpretation'
  | 'transfer';

export type Answer = 'yes' | 'no' | 'unsure';

export type StuckQuestion = {
  cause: StuckCause;
  text: string;
  /** The answer that means this step is fine. */
  fine: 'yes' | 'no';
};

export const STUCK_QUESTIONS: readonly StuckQuestion[] = [
  { cause: 'comprehension', text: 'Can you say in your own words what the question asks you to find?', fine: 'yes' },
  { cause: 'notation', text: 'Do you know what every symbol and term in the question means?', fine: 'yes' },
  { cause: 'objective', text: 'Do you know what a finished answer looks like: a number with units, an expression, a proof, a yes or no?', fine: 'yes' },
  { cause: 'prerequisite', text: 'Could you explain the rule or idea this topic builds on, without notes?', fine: 'yes' },
  { cause: 'strategy', text: 'Do you have an idea for a first step, even one you are not sure will work?', fine: 'yes' },
  { cause: 'representation', text: 'Have you written the situation down as a diagram, a table or equations?', fine: 'yes' },
  { cause: 'calculation', text: 'Going back through your working, does each line follow from the one before?', fine: 'yes' },
  { cause: 'interpretation', text: 'Does your result make sense: units, size, sign, and what happens in simple cases?', fine: 'yes' },
  { cause: 'transfer', text: 'Does this problem look unlike the examples you have worked before?', fine: 'no' },
];

export type Diagnosis = {
  cause: StuckCause;
  title: string;
  explanation: string;
  actions: string[];
  /** Closest mistake-journal error type, for logging it. */
  errorType: ErrorType;
  /** Where in the app the first action can be done, if anywhere. */
  link?: { label: string; pathname: string };
};

export const DIAGNOSES: Record<StuckCause, Diagnosis> = {
  comprehension: {
    cause: 'comprehension',
    title: 'The question itself is not clear yet',
    explanation: 'It is hard to solve a problem before you can state it. This is the most common obstacle and the quickest to fix.',
    actions: ['Rewrite the question as one sentence that starts "Find…" or "Show that…".', 'List what is given and what is unknown, with units.', 'Underline the words that set conditions, such as "at least", "constant" or "initially".'],
    errorType: 'concept',
  },
  notation: {
    cause: 'notation',
    title: 'A symbol or term is unfamiliar',
    explanation: 'One unknown symbol can block the whole problem, even when the method is familiar.',
    actions: ['Write each unfamiliar symbol or term down.', 'Look each one up in your notes or the formula library and write its meaning next to it.', 'Read the question again with the meanings filled in.'],
    errorType: 'notation',
    link: { label: 'Open the formula library', pathname: '/formulas' },
  },
  objective: {
    cause: 'objective',
    title: 'The goal is not pinned down',
    explanation: 'Without knowing what a finished answer looks like, it is hard to tell which steps move towards it.',
    actions: ['Write the form of the final answer: a number with units, an expression in which variables, a proof of which statement.', 'Write the last line first, with a blank for the answer, and work towards it.'],
    errorType: 'strategy',
  },
  prerequisite: {
    cause: 'prerequisite',
    title: 'Something this builds on is shaky',
    explanation: 'The difficulty may not be this problem at all, but an earlier idea it relies on.',
    actions: ['Name the idea or rule you could not explain.', 'Review it with one short example before coming back.', 'Then try the original problem again without looking at the review.'],
    errorType: 'prerequisite',
    link: { label: 'Find it in Knowledge', pathname: '/knowledge' },
  },
  strategy: {
    cause: 'strategy',
    title: 'No way in yet',
    explanation: 'You understand the question but do not see where to start. That calls for a strategy, not more reading.',
    actions: ['Try a simpler case: smaller numbers, one dimension, a special value.', 'Work backwards from what you need to find.', 'Find a solved example with the same structure and copy its first step.'],
    errorType: 'strategy',
  },
  representation: {
    cause: 'representation',
    title: 'The problem is still in your head',
    explanation: 'Many problems only open up once they are written down in a form you can work with.',
    actions: ['Draw a diagram and label every known and unknown quantity.', 'Turn each sentence of the question into an equation or a row of a table.'],
    errorType: 'concept',
  },
  calculation: {
    cause: 'calculation',
    title: 'A step in the working breaks',
    explanation: 'The approach may be right while one line has a slip in it.',
    actions: ['Check one line at a time: signs, brackets, units and powers.', 'Substitute simple numbers into two consecutive lines; they should agree.', 'Redo the first line that disagrees, slowly.'],
    errorType: 'algebra',
  },
  interpretation: {
    cause: 'interpretation',
    title: 'The result does not make sense yet',
    explanation: 'A result that fails a sense check points back to a wrong step or a wrong model.',
    actions: ['Check the units of the result.', 'Estimate the size you expected and compare.', 'Try a limiting case, such as zero or a very large value, and see if the result behaves sensibly.'],
    errorType: 'interpretation',
  },
  transfer: {
    cause: 'transfer',
    title: 'It looks different from what you have practised',
    explanation: 'The method you know may apply, but the surface of this problem hides it.',
    actions: ['Ignore the context and write what kind of problem it is underneath.', 'Map it onto a solved example: which quantity plays which role?', 'Apply the example\'s method step by step.'],
    errorType: 'strategy',
  },
};

export const NO_OBSTACLE = {
  title: 'No single obstacle stood out',
  explanation: 'Each check came back fine, so the block may be fatigue or one hard step that needs a fresh look.',
  actions: ['Take a five minute break away from the screen.', 'Explain your working so far out loud, as if to someone else.', 'Ask the tutor in "Why am I stuck" mode for a closer look.'],
};

export type StuckState = { answers: Answer[] };

/** The next question to ask, or the result once the diagnosis is done. */
export function step(state: StuckState): { question: StuckQuestion; index: number } | { done: true; diagnosis: Diagnosis | null } {
  for (let i = 0; i < state.answers.length; i++) {
    const q = STUCK_QUESTIONS[i]!;
    const a = state.answers[i]!;
    if (a === 'unsure' || a !== q.fine) return { done: true, diagnosis: DIAGNOSES[q.cause] };
  }
  const index = state.answers.length;
  if (index >= STUCK_QUESTIONS.length) return { done: true, diagnosis: null };
  return { question: STUCK_QUESTIONS[index]!, index };
}
