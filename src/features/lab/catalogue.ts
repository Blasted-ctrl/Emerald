import { seededInts } from './engines/random';
import type { Operation } from './engines/structures';
import type { Variable, Visualization } from './schema';

export type LabGroup = 'maths' | 'engineering' | 'cs' | 'systems';

export const GROUP_TITLES: Record<LabGroup, string> = {
  maths: 'Maths',
  engineering: 'Engineering',
  cs: 'Computer science',
  systems: 'Computer systems',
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
    id: 'fourier-series',
    group: 'maths',
    title: 'Fourier series',
    summary: 'Build a square, sawtooth or triangle wave from sines and watch the Gibbs overshoot.',
    assumptions:
      'The wave has a period of 1 s and amplitude A (the sawtooth is 2At on (-1/2, 1/2); the triangle peaks at t = 1/4). The partial sum keeps harmonics 1 to N; square and triangle waves have odd harmonics only, so an even N adds nothing. Coefficients are the closed forms, checked against numerical integration over one period. Next to a jump the partial sum overshoots by about 9 % of the jump however large N gets (the Gibbs phenomenon): the overshoot narrows but does not shrink.',
    create: () => ({
      version: 1,
      type: 'fourier-series',
      title: 'Fourier series',
      variables: [v('N', 1, 60, 1, 5, 'harmonics'), v('A', 0.5, 2, 0.1, 1, 'amplitude')],
      params: { wave: 'square' },
    }),
  },
  {
    id: 'fourier-transform',
    group: 'maths',
    title: 'Fourier transform',
    summary: 'A pulse and its spectrum: narrower in time means wider in frequency.',
    assumptions:
      'The rectangle, Gaussian (w is its standard deviation) and tone burst are centred on t = 0; the exponential e^(-t/w) starts at t = 0. X(f) is the integral of x(t) e^(-i 2π f t) over all time, computed numerically (Simpson’s rule over the pulse, with the Gaussian and the exponential cut off once they fall below 1e-6 of their peak) and drawn against the closed form. Only the magnitude |X(f)| is plotted. The tone burst is a rectangular window of width w times cos(2π f0 t), so its spectrum is two shifted sinc functions that overlap when f0 w is small.',
    create: () => ({
      version: 1,
      type: 'fourier-transform',
      title: 'Fourier transform',
      variables: [v('w', 0.1, 4, 0.05, 1, 'width', 's'), v('f0', 0, 10, 0.5, 4, 'burst carrier', 'Hz')],
      params: { pulse: 'rect' },
    }),
  },
  {
    id: 'taylor',
    group: 'maths',
    title: 'Taylor series',
    summary: 'Polynomial approximations about a point, the true error and the Lagrange bound on it.',
    assumptions:
      'Coefficients come from the exact derivatives of each function. The Lagrange remainder bound is M |x0 - a|^(n+1) / (n+1)!, with M the largest |f^(n+1)| between a and x0, found exactly because each derivative here is monotonic or bounded by 1 on that interval. Outside the radius of convergence (|x - a| ≥ 1 + a for ln(1 + x), |x - a| ≥ 1 - a for 1/(1 - x)) the error grows with n instead of shrinking. Floating point limits the error readout to about 1e-15.',
    create: () => ({
      version: 1,
      type: 'taylor',
      title: 'Taylor series',
      variables: [v('n', 0, 20, 1, 5, 'degree'), v('a', -3, 3, 0.1, 0, 'centre'), v('x0', -6, 6, 0.1, 2, 'error measured at')],
      ranges: { x: { min: -7, max: 7 }, y: { min: -3, max: 3 } },
      params: { fn: 'sin' },
    }),
  },
  {
    id: 'convolution',
    group: 'maths',
    title: 'Convolution',
    summary: 'Flip h, slide it across x and integrate the product: y(t) = ∫ x(τ) h(t - τ) dτ.',
    assumptions:
      'Both signals start at t = 0: a rectangle of height 1 and width w, a decaying exponential e^(-t/w), or a triangle of height 1 and base w. The integral is computed with Simpson’s rule between the points where either signal jumps or bends (accurate to about 1e-9) and drawn against the closed form where one exists (rect with rect, rect with exp, exp with exp). The exponential is cut off at 12 time constants, which changes values by less than 1e-5.',
    create: () => ({
      version: 1,
      type: 'convolution',
      title: 'Convolution',
      variables: [v('wx', 0.2, 3, 0.1, 1, 'x width', 's'), v('wh', 0.2, 3, 0.1, 0.5, 'h width or time constant', 's'), v('t0', -1, 6, 0.05, 0.8, 'slide to', 's')],
      params: { x: 'rect', h: 'exp' },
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
    id: 'sampling',
    group: 'engineering',
    title: 'Sampling and aliasing',
    summary: 'Sample one or two tones, see the spectrum fold at fs / 2 and the alias the samples really describe.',
    assumptions:
      'Ideal instantaneous sampling with no anti-aliasing filter. The reconstruction is Whittaker–Shannon (sinc) interpolation from samples over a longer window than the one shown, so it is close to, but not exactly, the band-limited signal. The spectrum is a DFT of 2 s of samples, so its bins are 0.5 Hz apart; with these slider steps every tone and alias lands exactly on a bin. Other frequencies would spread into neighbouring bins (leakage). The tones are sines, x = sin(2π f1 t) + a2 sin(2π f2 t), so a tone exactly at fs / 2 is sampled at its zero crossings and vanishes.',
    create: () => ({
      version: 1,
      type: 'sampling',
      title: 'Sampling and aliasing',
      variables: [
        v('f1', 0.5, 30, 0.5, 7, 'tone 1', 'Hz'),
        v('f2', 0.5, 30, 0.5, 2, 'tone 2', 'Hz'),
        v('a2', 0, 1, 0.05, 0, 'tone 2 amplitude'),
        v('fs', 2, 40, 0.5, 10, 'sample rate', 'Hz'),
      ],
    }),
  },
  {
    id: 'op-amp',
    group: 'engineering',
    title: 'Op amps',
    summary: 'Inverting, non-inverting, follower, summing and difference amplifiers, with finite gain and clipping.',
    assumptions:
      'The op amp has infinite input resistance, zero output resistance and unlimited bandwidth, but a finite open-loop gain A: the output is the ideal value times Aβ / (1 + Aβ), where β is the feedback fraction. The output clips at ±vsat. The summing and difference amplifiers use equal resistors Rin on both inputs (and Rf on both feedback and ground legs of the difference amplifier). Offsets, bias currents and slew rate are not modelled.',
    create: () => ({
      version: 1,
      type: 'op-amp',
      title: 'Op-amp amplifier',
      variables: [
        v('Rin', 1, 100, 1, 10, 'input resistor', 'kΩ'),
        v('Rf', 1, 200, 1, 47, 'feedback resistor', 'kΩ'),
        v('vin', 0, 5, 0.05, 1, 'input amplitude', 'V'),
        v('v2', -5, 5, 0.1, 0.5, 'second input (DC)', 'V'),
        v('vsat', 1, 15, 0.5, 12, 'supply rail', 'V'),
        v('logA', 1, 7, 0.5, 5, 'open-loop gain, log10'),
      ],
      params: { config: 'inverting' },
    }),
  },
  {
    id: 'rc-filter',
    group: 'engineering',
    title: 'RC filters and Bode plots',
    summary: 'First-order low- and high-pass filters: cutoff 1/(2πRC), −3 dB and −20 dB per decade.',
    assumptions:
      'Ideal resistor and capacitor driven by an ideal source with no load on the output. Units are kilohms and nanofarads, so the cutoff is in hertz. Magnitude is 20 log10 |H| and phase the angle of H(j2πf), both exact. The test tone shows the steady state only, after the start-up transient has died away.',
    create: () => ({
      version: 1,
      type: 'filter',
      title: 'RC filter',
      variables: [v('R', 0.1, 100, 0.1, 1, 'resistance', 'kΩ'), v('C', 1, 1000, 1, 100, 'capacitance', 'nF'), v('logf', 0, 6, 0.05, 4, 'test tone, log10', 'Hz')],
      params: { kind: 'rc-low' },
    }),
  },
  {
    id: 'rlc-filter',
    group: 'engineering',
    title: 'RLC filters',
    summary: 'Second-order low-, high-, band-pass and notch filters: resonance, Q and bandwidth.',
    assumptions:
      'Ideal series R, L and C, output taken across C (low-pass), L (high-pass), R (band-pass) or L and C together (notch), with no load. Units are kilohms, millihenries and nanofarads. f0 = 1/(2π√(LC)), Q = (1/R)√(L/C) and the −3 dB bandwidth of the band-pass is f0 / Q. Real inductors add winding resistance, which lowers Q.',
    create: () => ({
      version: 1,
      type: 'filter',
      title: 'RLC filter',
      variables: [
        v('R', 0.01, 10, 0.01, 0.1, 'resistance', 'kΩ'),
        v('L', 0.1, 100, 0.1, 10, 'inductance', 'mH'),
        v('C', 1, 1000, 1, 100, 'capacitance', 'nF'),
        v('logf', 1, 7, 0.05, 3.7, 'test tone, log10', 'Hz'),
      ],
      params: { kind: 'rlc-band' },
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
  {
    id: 'graph',
    group: 'cs',
    title: 'Graph search',
    summary: 'Breadth-first, depth-first and Dijkstra’s shortest paths, step by step.',
    assumptions:
      'Neighbours are explored in alphabetical order. BFS finds paths with the fewest edges and ignores weights; DFS is the recursive version, so it goes as deep as it can before backing up; Dijkstra needs non-negative weights and takes the closest unfinished node from a priority queue (ties broken alphabetically). Undirected edges can be walked both ways.',
    create: () => ({
      version: 1,
      type: 'graph',
      title: 'Graph search',
      variables: [],
      params: {
        algorithm: 'bfs',
        directed: false,
        nodes: ['A', 'B', 'C', 'D', 'E', 'F'],
        edges: [
          { from: 'A', to: 'B', weight: 4 },
          { from: 'A', to: 'C', weight: 2 },
          { from: 'B', to: 'C', weight: 1 },
          { from: 'B', to: 'D', weight: 5 },
          { from: 'C', to: 'D', weight: 8 },
          { from: 'C', to: 'E', weight: 10 },
          { from: 'D', to: 'E', weight: 2 },
          { from: 'D', to: 'F', weight: 6 },
          { from: 'E', to: 'F', weight: 3 },
        ],
        start: 'A',
        target: 'F',
      },
    }),
  },
  {
    id: 'hash-table',
    group: 'cs',
    title: 'Hash tables',
    summary: 'h(k) = k mod m with chaining, linear or quadratic probing: collisions, probes and load factor.',
    assumptions:
      'Keys are whole numbers hashed by k mod m. Chaining appends to the slot’s list. Linear probing tries h, h + 1, h + 2, …; quadratic probing tries h, h + 1, h + 4, h + 9, … (all mod m), which may miss free slots when the table is over half full. Open addressing deletes with a tombstone, so later searches keep probing past it and inserts may reuse it. A probe is one slot (or list entry) examined. The table never resizes.',
    create: () => ({
      version: 1,
      type: 'hash-table',
      title: 'Hash table',
      variables: [],
      params: {
        size: 7,
        scheme: 'linear',
        operations: [
          { op: 'insert', key: 10 },
          { op: 'insert', key: 22 },
          { op: 'insert', key: 31 },
          { op: 'insert', key: 4 },
          { op: 'insert', key: 15 },
          { op: 'insert', key: 28 },
          { op: 'search', key: 31 },
          { op: 'delete', key: 22 },
          { op: 'search', key: 15 },
        ],
      },
    }),
  },
  {
    id: 'recursion',
    group: 'cs',
    title: 'Recursion and the call stack',
    summary: 'Factorial, Fibonacci (with or without memoisation), fast powers and the Towers of Hanoi.',
    assumptions:
      'Each call pushes a frame holding its argument; a return pops it and hands the value to the caller. Calls are counted including those answered from the memo. Real stack frames also hold the return address, saved registers and locals, and real stacks have a size limit that deep recursion can overflow.',
    create: () => ({
      version: 1,
      type: 'recursion',
      title: 'Recursion',
      variables: [],
      params: { fn: 'fibonacci', n: 5, memo: false },
    }),
  },
  {
    id: 'dp',
    group: 'cs',
    title: 'Dynamic programming',
    summary: 'Fill the table for the longest common subsequence or the 0/1 knapsack, then trace the answer back.',
    assumptions:
      'Bottom-up tabulation, one cell per step in row order. Each cell depends only on cells above and to the left, which is why that order works. Traceback prefers going up when two choices tie, so it shows one optimal answer of possibly several.',
    create: () => ({
      version: 1,
      type: 'dp',
      title: 'Dynamic programming',
      variables: [],
      params: { problem: 'lcs', a: 'ABCBDAB', b: 'BDCABA', weights: [1, 3, 4, 5], values: [1, 4, 5, 7], capacity: 7 },
    }),
  },

  // ---- Computer systems -----------------------------------------------------------------------
  {
    id: 'pipeline',
    group: 'systems',
    title: 'CPU pipeline',
    summary: 'A five-stage pipeline: data hazards, stalls, forwarding and taken branches, cycle by cycle.',
    assumptions:
      'Classic in-order five-stage pipeline (IF, ID, EX, MEM, WB), one instruction issued per cycle. Registers are written in the first half of WB and read in the second half of ID. Without forwarding a dependent instruction waits in ID until its producer is in WB; with forwarding, ALU results reach the next EX at once, but a load’s value is ready only after MEM, so a load followed by a user still costs one stall. Stores need their data register in EX like any other source. Branches are predicted not taken and resolved in EX, so a taken branch flushes the two instructions fetched after it. No cache misses, structural hazards or exceptions.',
    create: () => ({
      version: 1,
      type: 'pipeline',
      title: 'CPU pipeline',
      variables: [],
      params: {
        forwarding: false,
        instructions: [
          { op: 'lw', rd: 1, rs: 2, rt: 0, taken: false },
          { op: 'add', rd: 3, rs: 1, rt: 4, taken: false },
          { op: 'sub', rd: 5, rs: 3, rt: 6, taken: false },
          { op: 'and', rd: 6, rs: 7, rt: 8, taken: false },
          { op: 'beq', rd: 0, rs: 5, rt: 0, taken: true },
          { op: 'or', rd: 9, rs: 6, rt: 7, taken: false },
          { op: 'sw', rd: 0, rs: 2, rt: 9, taken: false },
        ],
      },
    }),
  },
  {
    id: 'cache',
    group: 'systems',
    title: 'Cache memory',
    summary: 'Direct-mapped to fully associative: tag, index and offset, hits, and compulsory, conflict and capacity misses.',
    assumptions:
      'Byte addresses are split into tag, set index and block offset. Every access is a read that loads the whole block on a miss. LRU evicts the block used longest ago in the set; FIFO the one loaded longest ago. Misses are classified the textbook way: the first access to a block is compulsory, a miss that a fully associative LRU cache of the same size would also have taken is capacity, and the rest are conflict. Writes, dirty bits and multi-level caches are not modelled.',
    create: () => ({
      version: 1,
      type: 'cache',
      title: 'Cache memory',
      variables: [],
      params: { lines: 4, blockSize: 16, ways: 1, policy: 'lru', addresses: [0, 4, 64, 0, 32, 36, 128, 64, 16, 20, 0, 48] },
    }),
  },
  {
    id: 'paging',
    group: 'systems',
    title: 'Virtual memory and paging',
    summary: 'Translate virtual addresses through a page table, count page faults with FIFO, LRU or optimal replacement.',
    assumptions:
      'Single-level page table, one process, every page starts on disk (pure demand paging). A virtual address splits into a page number and an offset; the physical address is frame × page size + offset. OPT (Belady’s optimal) evicts the page used furthest in the future, which needs the whole future trace, so it is a yardstick rather than something an OS can run. FIFO can fault more with more frames (Belady’s anomaly); LRU and OPT cannot. No TLB, dirty pages or prefetching.',
    create: () => ({
      version: 1,
      type: 'paging',
      title: 'Paging',
      variables: [],
      params: { frames: 3, pageSize: 1024, policy: 'fifo', addresses: [1124, 2056, 3572, 4116, 1924, 2092, 5132, 1024, 3048, 3136, 4352, 5820] },
    }),
  },
  {
    id: 'heap',
    group: 'systems',
    title: 'Heap allocation',
    summary: 'First, next, best and worst fit: where each block lands, fragmentation and failed requests.',
    assumptions:
      'One contiguous heap measured in bytes, with no headers, alignment or growth. Freed blocks merge with free neighbours at once. Next fit resumes searching where the last allocation ended and wraps around. A request fails when no single free block is big enough, even if the total free space would be.',
    create: () => ({
      version: 1,
      type: 'heap',
      title: 'Heap allocation',
      variables: [],
      params: {
        size: 64,
        policy: 'first',
        operations: [
          { op: 'alloc', name: 'A', size: 20 },
          { op: 'alloc', name: 'B', size: 10 },
          { op: 'alloc', name: 'C', size: 10 },
          { op: 'alloc', name: 'D', size: 24 },
          { op: 'free', name: 'A' },
          { op: 'free', name: 'C' },
          { op: 'alloc', name: 'E', size: 8 },
          { op: 'alloc', name: 'F', size: 20 },
        ],
      },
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
    case 'filter':
      return catalogueEntry(viz.params.kind.startsWith('rc-') ? 'rc-filter' : 'rlc-filter');
    default:
      return catalogueEntry(viz.type);
  }
}
