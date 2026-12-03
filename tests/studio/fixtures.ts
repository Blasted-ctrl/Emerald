import type { StudioSource } from '@/features/studio/cache';

/** Sources as they would be sent: a PDF (pages 1–3) and a notebook (pages 4 and 5). */
export const SOURCES: StudioSource[] = [
  { kind: 'document', documentId: 'd1', title: 'Signals and Systems', pages: [0, 1, 2] },
  { kind: 'notebook', notebookId: 'n1', title: 'Lecture notes', pageIds: ['p4', 'p5'], pageNumbers: [4, 5] },
];

export const cite = (source: string, page: number) => ({ source, page });

export const GUIDE = {
  title: 'Fourier series',
  overview: 'Periodic signals as sums of sinusoids.',
  sections: [
    { heading: 'Key idea', body: 'Any reasonable periodic signal is a sum of harmonics $e^{jk\\omega_0 t}$.', citations: [cite('Signals and Systems', 2), cite('Made up book', 9)] },
    { heading: 'Coefficients', body: 'Project onto each harmonic.', citations: [cite('signals  and systems', 4)] },
    { heading: '', body: 'dropped: no heading', citations: [] },
  ],
  selfTest: [{ question: 'What is $\\omega_0$?', answer: 'The fundamental frequency.' }],
};

export const FORMULAS = {
  title: 'RLC formulas',
  sections: [
    {
      heading: 'Second-order circuits',
      formulas: [
        {
          name: 'Natural frequency',
          latex: '$$\\omega_0 = \\frac{1}{\\sqrt{LC}}$$',
          meaning: 'Undamped oscillation frequency.',
          variables: [
            { symbol: 'L', meaning: 'inductance', unit: 'H' },
            { symbol: 'C', meaning: 'capacitance', unit: null },
          ],
          conditions: 'Linear, time-invariant components.',
          citations: [cite('Lecture notes', 5)],
        },
        { name: 'Broken', latex: 'a $ b', meaning: '', variables: [], conditions: '', citations: [] },
        { name: 'Damping', latex: '\\zeta = \\frac{R}{2}\\sqrt{C/L} < 1', meaning: 'Underdamped when below one.', variables: [], conditions: '', citations: [] },
      ],
    },
  ],
};

export const GLOSSARY = {
  title: 'Glossary',
  terms: [
    { term: 'Zeta', definition: 'Damping ratio.', example: '', related: ['Q factor'], citations: [] },
    { term: 'alias', definition: 'A frequency that looks like another after sampling.', example: 'A wagon wheel.', related: [], citations: [] },
    { term: 'Alias', definition: 'duplicate, dropped', example: '', related: [], citations: [] },
    { term: '', definition: 'no term', example: '', related: [], citations: [] },
  ],
};

export const FAQ = { title: 'FAQ', items: [{ question: 'Why complex exponentials?', answer: 'They are eigenfunctions of LTI systems.', citations: [] }] };

export const MIND_MAP = {
  title: 'Sampling',
  nodes: [
    { id: 'root', label: 'Sampling', parentId: null, note: 'Turning continuous signals into sequences.' },
    { id: 'a', label: 'Nyquist rate', parentId: 'root', note: '' },
    { id: 'b', label: 'Aliasing', parentId: 'root', note: '' },
    { id: 'c', label: 'Anti-alias filter', parentId: 'b', note: '' },
    { id: 'orphan', label: 'Orphan', parentId: 'missing', note: '' },
    { id: 'x', label: 'Loop x', parentId: 'y', note: '' },
    { id: 'y', label: 'Loop y', parentId: 'x', note: '' },
  ],
};

export const COMPARISON = {
  title: 'BFS and DFS',
  items: ['BFS', 'DFS'],
  rows: [
    { aspect: 'Structure', cells: ['Queue', 'Stack'] },
    { aspect: 'Shortest paths', cells: ['Yes, unweighted'] },
  ],
  summary: 'Use BFS for fewest edges.',
  citations: [],
};

export const AUDIO = {
  title: 'Sampling in ten minutes',
  chapters: [
    {
      title: 'Why sample',
      summary: 'Computers need numbers.',
      segments: [
        { speaker: 'a', say: 'Welcome. Today we look at sampling. It turns a signal into numbers.', show: 'Welcome. Today: **sampling**.', citations: [cite('Signals and Systems', 1)], checkpoint: null },
        { speaker: 'b', say: 'So what is the catch?', show: '', citations: [], checkpoint: 'What could go wrong if we sample too slowly?' },
      ],
    },
    { title: 'Aliasing', summary: '', segments: [{ speaker: 'a', say: 'Frequencies above half the rate fold back. $f_s/2$ is the limit.', show: '$f_s/2$', citations: [], checkpoint: null }] },
    { title: 'Empty', summary: '', segments: [{ speaker: 'a', say: '$$x^2$$', show: '', citations: [], checkpoint: null }] },
  ],
};

export const TRANSLATOR = {
  concept: 'Exponential decay',
  conceptId: 'c-decay',
  representations: [
    { kind: 'verbal', meaningful: true, title: 'In words', body: 'It shrinks by the same fraction each step.', exactness: 'qualitative', limits: '', visualizationJson: null, citations: [] },
    { kind: 'symbolic', meaningful: true, title: 'Symbols', body: '$y = e^{-kt}$', exactness: 'exact', limits: '', visualizationJson: null, citations: [] },
    {
      kind: 'graphical',
      meaningful: true,
      title: 'Graph',
      body: 'A curve that halves at a fixed interval.',
      exactness: 'exact',
      limits: '',
      visualizationJson: JSON.stringify({
        version: 1,
        type: 'function-plot',
        title: 'Decay',
        expressions: ['exp(-k x)'],
        variables: [{ name: 'k', min: 0.1, max: 3, step: 0.1, value: 1 }],
        ranges: { x: { min: 0, max: 5 }, y: { min: 0, max: 1.2 } },
      }),
      citations: [],
    },
    { kind: 'numerical', meaningful: false, title: '', body: '', exactness: 'approximate', limits: 'Not useful here.', visualizationJson: null, citations: [] },
    { kind: 'analogy', meaningful: true, title: 'Cooling coffee', body: 'Coffee cooling toward room temperature.', exactness: 'qualitative', limits: 'Breaks when the room warms up.', visualizationJson: null, citations: [] },
    { kind: 'verbal', meaningful: true, title: 'Duplicate', body: 'dropped', exactness: 'exact', limits: '', visualizationJson: null, citations: [] },
  ],
  consistency: 'All use the same k.',
  translations: [
    { from: 'symbolic', to: 'graphical', prompt: 'Sketch $e^{-2t}$.', answer: 'Halves every $\\ln 2 / 2$.' },
    { from: 'numerical', to: 'verbal', prompt: 'Dropped: numerical was not meaningful.', answer: 'x' },
  ],
};

export const PROJECT = {
  title: 'Numerical differentiation in C++',
  summary: 'Compare finite differences.',
  language: 'C++',
  objectives: ['See truncation and round-off error'],
  prerequisites: ['Derivatives'],
  constraints: ['No libraries'],
  milestones: [
    {
      title: 'Forward difference',
      goal: 'Approximate f′(1) for f = sin.',
      instructions: 'Write `forward(f, x, h)`.\n\n```cpp\ndouble forward(double (*f)(double), double x, double h);\n```',
      hints: ['Use the definition of the derivative.', 'Divide f(x+h) − f(x) by h.'],
      tests: [
        { kind: 'numeric', description: 'Print forward(sin, 1, 1e-5)', input: 'h = 1e-5', expected: '0.5403', tolerance: 0.001 },
        { kind: 'numeric', description: 'Not a number expected', input: '', expected: 'about half', tolerance: null },
      ],
    },
    {
      title: 'Central difference',
      goal: 'Second-order accuracy.',
      instructions: `Full solution:\n\n\`\`\`cpp\n${Array.from({ length: 20 }, (_, i) => `line ${i};`).join('\n')}\n\`\`\``,
      hints: [],
      tests: [{ kind: 'exact', description: 'Print the order', input: '', expected: '2', tolerance: null }],
    },
    { title: 'Reflect', goal: '', instructions: 'Plot the error against h.', hints: [], tests: [{ kind: 'check', description: 'The error curve has a V shape', input: '', expected: 'ignored', tolerance: null }] },
  ],
  reflection: ['Why does the error grow for tiny h?'],
  extensions: ['Richardson extrapolation'],
  labExperimentId: 'function-plot',
  conceptId: 'c-unknown',
};

export const REVERSE = {
  title: 'How an LRU cache decides',
  system: 'A cache of three slots receives A B C A D.',
  labExperimentId: 'lru',
  stages: [
    { observation: 'After A B C, the cache is full.', question: 'What happens on A?', reveal: 'A hit; A becomes most recent.', principle: 'Recency order' },
    { observation: 'D arrives.', question: 'Which is evicted?', reveal: 'B, the least recently used.', principle: 'Evict the LRU' },
  ],
  principles: [{ name: 'Recency', statement: 'Order by last use.', conceptId: null }],
  formalization: 'A hash map plus a doubly linked list.',
  transfer: 'How would LFU differ?',
  citations: [],
};

export const WHAT_IF = {
  title: 'Damped oscillator',
  baseline: 'A mass on a spring with light damping.',
  assumptions: ['Linear spring'],
  labExperimentId: 'not-a-lab-id',
  scenarios: [
    { kind: 'parameter', change: 'damping doubles', question: 'What happens to the decay?', outcome: 'Faster decay.', explanation: 'Larger c.' },
    { kind: 'weird', change: 'mass halves', question: 'Frequency?', outcome: 'Up by √2.', explanation: '' },
  ],
  citations: [],
};

export const DNA = {
  concept: 'Eigenvalues',
  conceptId: null,
  summary: 'Scalars where A v = λ v.',
  components: [
    { name: 'Matrix multiplication', role: 'How A acts on v.', dependsOn: [], conceptId: 'c-matmul', check: 'Compute A v.', checkAnswer: '...' },
    { name: 'Determinant', role: 'Detects singularity.', dependsOn: ['Matrix multiplication'], conceptId: null, check: 'det of I?', checkAnswer: '1' },
    { name: 'Characteristic polynomial', role: 'det(A − λI) = 0.', dependsOn: ['Determinant', 'Eigen spaces'], conceptId: null, check: 'Degree?', checkAnswer: 'n' },
    { name: 'Eigen spaces', role: 'Null space of A − λI.', dependsOn: ['Characteristic polynomial', 'Unknown thing'], conceptId: null, check: 'Dimension?', checkAnswer: '≥ 1' },
  ],
};
