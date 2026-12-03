import { seededInts } from './engines/random';
import type { Operation } from './engines/structures';
import type { Variable, Visualization } from './schema';

export type LabGroup = 'maths' | 'engineering' | 'cs';

export const GROUP_TITLES: Record<LabGroup, string> = {
  maths: 'Maths',
  engineering: 'Engineering',
  cs: 'Computer science',
};

export type CatalogueEntry = {
  id: string;
  group: LabGroup;
  title: string;
  summary: string;
  /** What the model assumes and where it stops being right. */
  assumptions: string;
  create: () => Visualization;
};

const v = (name: string, min: number, max: number, step: number, value: number, label?: string, unit?: string): Variable => ({
  name,
  min,
  max,
  step,
  value,
  ...(label ? { label } : {}),
  ...(unit ? { unit } : {}),
});

const PLOT_NOTE =
  'Curves are sampled at a bounded number of points across the visible window, so detail narrower than the sample spacing can be missed, and jumps across asymptotes are detected by a heuristic.';

export const CATALOGUE: readonly CatalogueEntry[] = [
  // ---- Maths -------------------------------------------------------------------------------
  {
    id: 'function-plot',
    group: 'maths',
    title: 'Function explorer',
    summary: 'Plot y = f(x) with sliders, its derivative and area, and check two forms for equivalence.',
    assumptions: `${PLOT_NOTE} The derivative is a five-point central difference and the area is Simpson's rule with 256 intervals: numerical approximations that fail near kinks and discontinuities. The equivalence check compares both expressions at 64 seeded random points in [-10, 10]; agreement is strong evidence, not a proof.`,
    create: () => ({
      version: 1,
      type: 'function-plot',
      title: 'Function explorer',
      expressions: ['a sin(b x)', 'a b cos(b x)'],
      variables: [v('a', -3, 3, 0.1, 1.5), v('b', 0.1, 4, 0.1, 1)],
      ranges: { x: { min: -7, max: 7 }, y: { min: -4, max: 4 } },
      labels: { x: 'x', y: 'y' },
    }),
  },
  {
    id: 'parametric-plot',
    group: 'maths',
    title: 'Parametric curves',
    summary: 'Trace (x(t), y(t)). The default is a Lissajous figure.',
    assumptions: `${PLOT_NOTE} The parameter runs once across its range; a curve that needs a longer range to close will look unfinished.`,
    create: () => ({
      version: 1,
      type: 'parametric-plot',
      title: 'Lissajous figure',
      expressions: { x: 'sin(a t)', y: 'sin(b t + p)' },
      variables: [v('a', 1, 8, 1, 3), v('b', 1, 8, 1, 2), v('p', 0, 3.14, 0.01, 1.57, 'phase')],
      ranges: { t: { min: 0, max: 6.2832 }, x: { min: -1.6, max: 1.6 }, y: { min: -1.2, max: 1.2 } },
      samples: 1200,
    }),
  },
  {
    id: 'polar-plot',
    group: 'maths',
    title: 'Polar curves',
    summary: 'Plot r(theta). Negative r is drawn through the origin.',
    assumptions: `${PLOT_NOTE} theta runs over the stated range only; roses with a fractional k need a longer range to close.`,
    create: () => ({
      version: 1,
      type: 'polar-plot',
      title: 'Rose curve',
      expressions: { r: 'cos(k theta)' },
      variables: [v('k', 1, 9, 0.5, 4)],
      ranges: { theta: { min: 0, max: 6.2832 }, x: { min: -1.6, max: 1.6 }, y: { min: -1.2, max: 1.2 } },
      samples: 1200,
    }),
  },
  {
    id: 'vector-field',
    group: 'maths',
    title: 'Vector fields',
    summary: 'Arrows of a 2D field and trajectories. Tap the plot to drop an initial condition.',
    assumptions:
      'Trajectories use fixed-step RK4 (h = 0.02) for 20 time units or until they leave a box ten times the view. Arrow length is proportional to the field strength, scaled to the grid. The default is a damped pendulum, x = angle and y = angular velocity.',
    create: () => ({
      version: 1,
      type: 'vector-field',
      title: 'Damped pendulum',
      expressions: { dx: 'y', dy: '-sin(x) - b y' },
      variables: [v('b', 0, 1.5, 0.05, 0.25, 'damping')],
      ranges: { x: { min: -7, max: 7 }, y: { min: -4, max: 4 } },
      initial: [[-6, 3], [1, 0]],
      params: { tEnd: 20, h: 0.02 },
      labels: { x: 'angle', y: 'angular velocity' },
    }),
  },
  {
    id: 'phase-portrait',
    group: 'maths',
    title: 'Phase portraits',
    summary: "x' = A x for a 2x2 matrix: classification, eigenvectors and trajectories.",
    assumptions:
      'The system is linear with its only fixed point at the origin (unless det A = 0). Borderline cases (det, trace or the discriminant exactly zero) are decided with a small tolerance; for a nonlinear system these are exactly the cases a linearisation cannot settle. Trajectories use RK4 with h = 0.02.',
    create: () => ({
      version: 1,
      type: 'phase-portrait',
      title: 'Linear system',
      variables: [v('a', -3, 3, 0.1, -0.5), v('b', -3, 3, 0.1, 2), v('c', -3, 3, 0.1, -2), v('d', -3, 3, 0.1, -0.5)],
      ranges: { x: { min: -4, max: 4 }, y: { min: -3, max: 3 } },
      initial: [[3, 0], [-2, 2]],
      params: { tEnd: 15, h: 0.02 },
    }),
  },
  {
    id: 'ode',
    group: 'maths',
    title: 'First-order ODEs',
    summary: "Slope field and RK4 solution of y' = f(t, y), compared with a closed form.",
    assumptions:
      'RK4 with the step h shown. Its error is O(h^4), measured here against the closed form when one is given. Tap to drop another solution through a point; it is integrated forwards and backwards from there. Solutions stop if they blow up.',
    create: () => ({
      version: 1,
      type: 'ode',
      title: 'Exponential decay',
      expressions: { dy: '-k y', exact: 'exp(-k t)' },
      variables: [v('k', 0.1, 3, 0.05, 0.8)],
      ranges: { t: { min: 0, max: 6 }, y: { min: -0.2, max: 1.4 } },
      params: { y0: 1, h: 0.1 },
      labels: { x: 't', y: 'y' },
    }),
  },
  {
    id: 'matrix-2d',
    group: 'maths',
    title: 'Matrix transformations',
    summary: 'How a 2x2 matrix moves the grid and basis vectors; determinant and eigenvectors.',
    assumptions:
      'Exact formulas for 2x2 matrices in floating point. Eigenvectors are drawn only when the eigenvalues are real. A repeated eigenvalue is decided with a small tolerance.',
    create: () => ({
      version: 1,
      type: 'matrix-2d',
      title: 'Shear and stretch',
      variables: [v('a', -3, 3, 0.1, 1.5), v('b', -3, 3, 0.1, 0.5), v('c', -3, 3, 0.1, 0.5), v('d', -3, 3, 0.1, 1)],
      ranges: { x: { min: -4, max: 4 }, y: { min: -3, max: 3 } },
    }),
  },

  // ---- Engineering ------------------------------------------------------------------------
  {
    id: 'mass-spring-damper',
    group: 'engineering',
    title: 'Mass-spring-damper',
    summary: 'Free response of m x″ + c x′ + k x = 0, simulated and exact.',
    assumptions:
      'Ideal linear spring (Hooke), viscous damper (force proportional to velocity), rigid mass, no friction or gravity offset, no external force. RK4 with h = 0.01 s is plotted against the closed-form solution; the readout shows the largest difference between them.',
    create: () => ({
      version: 1,
      type: 'mass-spring-damper',
      title: 'Mass-spring-damper',
      variables: [
        v('m', 0.1, 5, 0.1, 1, 'mass', 'kg'),
        v('c', 0, 10, 0.05, 0.6, 'damping', 'N s/m'),
        v('k', 0.5, 20, 0.5, 4, 'stiffness', 'N/m'),
        v('x0', -2, 2, 0.1, 1, 'initial position', 'm'),
        v('v0', -5, 5, 0.1, 0, 'initial velocity', 'm/s'),
      ],
      params: { tEnd: 20, h: 0.01 },
    }),
  },
  {
    id: 'rc-circuit',
    group: 'engineering',
    title: 'RC circuit',
    summary: 'Capacitor voltage after a step: the time constant and the 63 % rule.',
    assumptions:
      'Ideal resistor, capacitor and step source; the capacitor starts empty. Units are kilohms, microfarads and volts, so time is in milliseconds. RK4 with 1500 steps across the window is drawn against the exact exponential.',
    create: () => ({
      version: 1,
      type: 'rlc',
      title: 'RC charging',
      variables: [v('R', 0.1, 10, 0.1, 1, 'resistance', 'kΩ'), v('C', 1, 500, 1, 100, 'capacitance', 'µF'), v('V', 1, 12, 0.5, 5, 'source', 'V')],
      params: { circuit: 'rc' },
    }),
  },
  {
    id: 'rl-circuit',
    group: 'engineering',
    title: 'RL circuit',
    summary: 'Inductor current after a step and its time constant L / R.',
    assumptions:
      'Ideal resistor, inductor (no winding resistance or saturation) and step source; no current before the step. Units are kilohms, henries and volts, so time is in milliseconds and current in milliamps.',
    create: () => ({
      version: 1,
      type: 'rlc',
      title: 'RL current rise',
      variables: [v('R', 0.1, 10, 0.1, 1, 'resistance', 'kΩ'), v('L', 0.1, 50, 0.1, 10, 'inductance', 'H'), v('V', 1, 12, 0.5, 5, 'source', 'V')],
      params: { circuit: 'rl' },
    }),
  },
  {
    id: 'rlc-circuit',
    group: 'engineering',
    title: 'Series RLC circuit',
    summary: 'Step response of the capacitor voltage: damping, natural frequency, overshoot.',
    assumptions:
      'Ideal series R, L and C driven by a step; everything at rest before it. Units are kilohms, henries, microfarads and volts, so time is in milliseconds. The same second-order equation as the mass-spring-damper, with L as mass, R as damping and 1/C as stiffness.',
    create: () => ({
      version: 1,
      type: 'rlc',
      title: 'Series RLC step response',
      variables: [
        v('R', 0, 2, 0.01, 0.2, 'resistance', 'kΩ'),
        v('L', 0.1, 5, 0.1, 1, 'inductance', 'H'),
        v('C', 1, 100, 1, 10, 'capacitance', 'µF'),
        v('V', 1, 12, 0.5, 5, 'source', 'V'),
      ],
      params: { circuit: 'rlc' },
    }),
  },
  {
    id: 'truth-table',
    group: 'engineering',
    title: 'Logic and truth tables',
    summary: 'Type a Boolean expression with AND, OR, NOT, XOR, NAND, NOR and see every input row.',
    assumptions:
      'Ideal gates with no propagation delay. Precedence, highest first: NOT, AND and NAND, XOR, OR and NOR; same-level operators group left to right. Up to six inputs (64 rows).',
    create: () => ({
      version: 1,
      type: 'logic',
      title: 'Truth table',
      variables: [],
      params: { mode: 'truth-table', expression: '(A XOR B) NAND C', inputs: '', bits: 3, direction: 'up', pulses: 8 },
    }),
  },
  {
    id: 'sequential-logic',
    group: 'engineering',
    title: 'Flip-flops, counters and FSMs',
    summary: 'Step an SR latch, a D flip-flop, a binary counter or a sequence detector through its inputs.',
    assumptions:
      'Ideal clocked logic: clean edges, no setup or hold violations and no metastability. S = R = 1 on the NOR latch is flagged as invalid instead of simulated, because the real outcome is a race.',
    create: () => ({
      version: 1,
      type: 'logic',
      title: 'Sequential logic',
      variables: [],
      params: { mode: 'd-flip-flop', expression: '', inputs: '1 0 1 1 0 0 1 0', bits: 3, direction: 'up', pulses: 10 },
    }),
  },

  // ---- Computer science ---------------------------------------------------------------------
  {
    id: 'sorting',
    group: 'cs',
    title: 'Sorting algorithms',
    summary: 'Bubble, insertion, merge and quicksort, every comparison and swap replayable.',
    assumptions:
      'Counts are of element comparisons and swaps (or writes, for merge sort) in these textbook versions: bubble sort stops early when a pass makes no swap; quicksort uses the Lomuto scheme with the last element as pivot, so it is quadratic on sorted input.',
    create: () => ({
      version: 1,
      type: 'sorting',
      title: 'Sorting',
      variables: [],
      params: { algorithm: 'bubble', values: seededInts(10, 1, 40, 11), target: 0 },
    }),
  },
  {
    id: 'searching',
    group: 'cs',
    title: 'Searching',
    summary: 'Linear and binary search, probe by probe.',
    assumptions: 'Binary search runs on the sorted copy of the values; linear search scans in the given order. A probe is one comparison with the target.',
    create: () => ({
      version: 1,
      type: 'sorting',
      title: 'Searching',
      variables: [],
      params: { algorithm: 'binary-search', values: seededInts(16, 1, 60, 5), target: 37 },
    }),
  },
  {
    id: 'stack-queue',
    group: 'cs',
    title: 'Stacks and queues',
    summary: 'Push, pop, enqueue and dequeue, including underflow.',
    assumptions: 'Unbounded array-backed structures; every operation shown is O(1). Popping or dequeuing an empty structure is reported as underflow.',
    create: () => ({
      version: 1,
      type: 'data-structure',
      title: 'Stack',
      variables: [],
      params: {
        structure: 'stack',
        operations: [
          { op: 'push', value: 4 },
          { op: 'push', value: 9 },
          { op: 'push', value: 2 },
          { op: 'pop' },
          { op: 'push', value: 7 },
          { op: 'pop' },
        ],
      },
    }),
  },
  {
    id: 'linked-list',
    group: 'cs',
    title: 'Linked lists',
    summary: 'Insert at the tail, search and delete in a singly linked list.',
    assumptions: 'A singly linked list with a head pointer only, so reaching the tail walks the list (O(n)). Delete removes the first matching value.',
    create: () => ({
      version: 1,
      type: 'data-structure',
      title: 'Linked list',
      variables: [],
      params: {
        structure: 'linked-list',
        operations: [
          { op: 'insert', value: 3 },
          { op: 'insert', value: 8 },
          { op: 'insert', value: 5 },
          { op: 'search', value: 5 },
          { op: 'delete', value: 8 },
        ],
      },
    }),
  },
  {
    id: 'bst',
    group: 'cs',
    title: 'Binary search trees',
    summary: 'Insert, search and delete, including the two-children case.',
    assumptions: 'An unbalanced BST without duplicates. Deleting a node with two children copies its in-order successor. Height depends on insertion order: sorted input gives a list.',
    create: () => ({
      version: 1,
      type: 'data-structure',
      title: 'Binary search tree',
      variables: [],
      params: {
        structure: 'bst',
        operations: [
          ...[50, 30, 70, 20, 40, 60, 80].map((value): Operation => ({ op: 'insert', value })),
          { op: 'search', value: 60 },
          { op: 'delete', value: 30 },
        ],
      },
    }),
  },
  {
    id: 'lru',
    group: 'cs',
    title: 'LRU cache',
    summary: 'Hits, misses and evictions for an access sequence.',
    assumptions: 'Every access is a read that loads the key on a miss. The least recently used key is evicted when the cache is full. Real caches add sets, ways and write policies, which are not modelled.',
    create: () => ({
      version: 1,
      type: 'lru',
      title: 'LRU cache',
      variables: [],
      params: { capacity: 3, accesses: ['A', 'B', 'C', 'A', 'D', 'B', 'E', 'A', 'B', 'C', 'D', 'E'] },
    }),
  },
];

export function catalogueEntry(id: string): CatalogueEntry | undefined {
  return CATALOGUE.find((e) => e.id === id);
}

/** Catalogue entry a saved visualisation most likely came from, for its assumptions note. */
export function entryForVisualization(viz: Visualization): CatalogueEntry | undefined {
  switch (viz.type) {
    case 'rlc':
      return catalogueEntry(viz.params.circuit === 'rc' ? 'rc-circuit' : viz.params.circuit === 'rl' ? 'rl-circuit' : 'rlc-circuit');
    case 'logic':
      return catalogueEntry(viz.params.mode === 'truth-table' ? 'truth-table' : 'sequential-logic');
    case 'sorting':
      return catalogueEntry(viz.params.algorithm.endsWith('search') ? 'searching' : 'sorting');
    case 'data-structure':
      return catalogueEntry(viz.params.structure === 'bst' ? 'bst' : viz.params.structure === 'linked-list' ? 'linked-list' : 'stack-queue');
    default:
      return catalogueEntry(viz.type);
  }
}
