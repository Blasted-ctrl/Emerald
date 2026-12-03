import type { ChoiceItem, DrillCategory } from './types';

/**
 * Strategy recognition: choose the method a problem needs and say why,
 * without solving it. Items of different families are mixed in a session,
 * because telling similar-looking problems apart is the skill (see
 * RESEARCH.md, interleaving). Each item names the cues that decide it.
 */

export const STRATEGY_FAMILIES: readonly (DrillCategory & { methods: readonly string[] })[] = [
  {
    id: 'integration',
    label: 'Integration techniques',
    description: 'Substitution, parts, partial fractions, trigonometric methods',
    topicName: 'Integration techniques',
    methods: ['Substitution', 'Integration by parts', 'Partial fractions', 'Trigonometric substitution', 'Trigonometric identity first', 'Direct antiderivative'],
  },
  {
    id: 'algebra',
    label: 'Quadratics and polynomials',
    description: 'Factor, formula, completing the square, reducing the degree',
    topicName: 'Quadratics',
    methods: ['Factor', 'Quadratic formula', 'Complete the square', 'Substitute to reduce the degree', 'Take square roots directly'],
  },
  {
    id: 'odes',
    label: 'Differential equations',
    description: 'Separable, linear, constant coefficients, exact, Laplace',
    topicName: 'Differential equations',
    methods: ['Separation of variables', 'Integrating factor', 'Characteristic equation', 'Undetermined coefficients', 'Exact equation', 'Laplace transform'],
  },
  {
    id: 'data_structures',
    label: 'Data structures',
    description: 'Pick the structure that makes the operations cheap',
    topicName: 'Data structures',
    methods: ['Hash map', 'Heap (priority queue)', 'Stack', 'Queue', 'Balanced search tree', 'Union-find', 'Trie'],
  },
  {
    id: 'algorithms',
    label: 'Algorithms',
    description: 'Search, shortest paths, windows, greedy, dynamic programming',
    topicName: 'Algorithms',
    methods: ['Binary search', 'Two pointers', 'Sliding window', 'Breadth-first search', "Dijkstra's algorithm", 'Dynamic programming', 'Greedy', 'Topological sort'],
  },
  {
    id: 'circuits',
    label: 'Circuit analysis',
    description: 'Reduction, nodal, mesh, Thévenin, superposition, phasors',
    topicName: 'Circuit analysis',
    methods: ['Series and parallel reduction', 'Voltage divider', 'Nodal analysis', 'Mesh analysis', 'Thévenin equivalent', 'Superposition', 'Phasor analysis'],
  },
  {
    id: 'distributions',
    label: 'Probability distributions',
    description: 'Which distribution models the situation',
    topicName: 'Probability distributions',
    methods: ['Binomial', 'Poisson', 'Normal', 'Geometric', 'Exponential', 'Hypergeometric', 'Uniform'],
  },
];

type Raw = [id: string, prompt: string, method: string, cues: string[], explanation: string];

const RAW: Record<string, Raw[]> = {
  integration: [
    ['int-1', '$\\int x\\,e^{x^2}\\,dx$', 'Substitution', ['The derivative of the inner function $x^2$ (that is $2x$) appears as a factor'], 'Let $u = x^2$; then $x\\,dx = du/2$ and the integral becomes $\\tfrac12\\int e^u\\,du$.'],
    ['int-2', '$\\int x^2 \\ln x\\,dx$', 'Integration by parts', ['A product of a polynomial and a logarithm', 'Differentiating $\\ln x$ makes it simpler'], 'Take $u = \\ln x$, $dv = x^2\\,dx$: the logarithm disappears after one step.'],
    ['int-3', '$\\int \\frac{3x+1}{(x-1)(x+2)}\\,dx$', 'Partial fractions', ['A rational function', 'The denominator is factored and of higher degree than the numerator'], 'Split into $\\frac{A}{x-1} + \\frac{B}{x+2}$; each piece integrates to a logarithm.'],
    ['int-4', '$\\int \\sqrt{9 - x^2}\\,dx$', 'Trigonometric substitution', ['A square root of $a^2 - x^2$'], 'Let $x = 3\\sin\\theta$ so the root becomes $3\\cos\\theta$.'],
    ['int-5', '$\\int \\sin^2 x\\,dx$', 'Trigonometric identity first', ['An even power of sine or cosine with no other factor'], 'Use $\\sin^2 x = \\tfrac12(1 - \\cos 2x)$, then integrate term by term.'],
    ['int-6', '$\\int \\frac{1}{1+x^2}\\,dx$', 'Direct antiderivative', ['A standard form you should recognise'], 'It is $\\arctan x + C$ directly.'],
    ['int-7', '$\\int e^{x}\\cos x\\,dx$', 'Integration by parts', ['A product of an exponential and a trigonometric function', 'Neither factor simplifies, so parts twice gives the integral back'], 'Parts twice, then solve for the integral.'],
    ['int-8', '$\\int \\frac{\\cos x}{1 + \\sin x}\\,dx$', 'Substitution', ['The numerator is the derivative of the denominator'], 'Let $u = 1 + \\sin x$; the integral is $\\ln|1 + \\sin x| + C$.'],
    ['int-9', '$\\int \\frac{x^2 + 1}{x^3 - x}\\,dx$', 'Partial fractions', ['A rational function whose denominator factors as $x(x-1)(x+1)$'], 'Factor the denominator and split into three simple fractions.'],
    ['int-10', '$\\int \\frac{dx}{(x^2 + 16)^{3/2}}$', 'Trigonometric substitution', ['A power of $x^2 + a^2$'], 'Let $x = 4\\tan\\theta$ so $x^2 + 16 = 16\\sec^2\\theta$.'],
    ['int-11', '$\\int \\tan^2 x\\,dx$', 'Trigonometric identity first', ['$\\tan^2$ has an identity with an easy antiderivative'], 'Use $\\tan^2 x = \\sec^2 x - 1$.'],
    ['int-12', '$\\int x\\cos(3x)\\,dx$', 'Integration by parts', ['A polynomial times a trigonometric function'], 'Take $u = x$ so it disappears after one step.'],
  ],
  algebra: [
    ['alg-1', 'Find the vertex of $y = x^2 + 6x + 5$.', 'Complete the square', ['You need the form $(x - h)^2 + k$, not the roots'], '$y = (x+3)^2 - 4$, so the vertex is $(-3, -4)$.'],
    ['alg-2', 'Solve $x^2 - 5x + 6 = 0$.', 'Factor', ['Integer roots: two numbers with product 6 and sum 5'], '$(x-2)(x-3) = 0$.'],
    ['alg-3', 'Solve $3x^2 + 7x - 2 = 0$.', 'Quadratic formula', ['No integer factor pair works', 'Leading coefficient is not 1'], 'The discriminant $49 + 24 = 73$ is not a square, so the roots are irrational.'],
    ['alg-4', 'Solve $x^4 - 5x^2 + 4 = 0$.', 'Substitute to reduce the degree', ['Only even powers of $x$ appear'], 'Let $u = x^2$: $u^2 - 5u + 4 = 0$.'],
    ['alg-5', 'Solve $(x - 3)^2 = 7$.', 'Take square roots directly', ['A square equals a constant'], '$x - 3 = \\pm\\sqrt7$.'],
    ['alg-6', 'Evaluate $\\int \\frac{dx}{x^2 + 4x + 13}$.', 'Complete the square', ['A quadratic denominator with no real roots'], '$x^2 + 4x + 13 = (x+2)^2 + 9$ gives an arctangent.'],
  ],
  odes: [
    ['ode-1', "$y' = x\\,y^2$", 'Separation of variables', ['The right side is a product of a function of $x$ and a function of $y$'], 'Write $y^{-2}\\,dy = x\\,dx$ and integrate both sides.'],
    ['ode-2', "$y' + \\frac{2}{x}\\,y = x$", 'Integrating factor', ['First order and linear in $y$', 'A non-constant coefficient'], 'Multiply by $\\mu = e^{\\int 2/x\\,dx} = x^2$.'],
    ['ode-3', "$y'' + 4y' + 13y = 0$", 'Characteristic equation', ['Linear, constant coefficients, homogeneous'], '$r^2 + 4r + 13 = 0$ gives $r = -2 \\pm 3i$.'],
    ['ode-4', "$y'' - y = 3x^2$", 'Undetermined coefficients', ['Constant coefficients', 'Polynomial forcing'], 'Try $y_p = Ax^2 + Bx + C$ and add the homogeneous solution.'],
    ['ode-5', '$(2xy + 3)\\,dx + (x^2 + 4y)\\,dy = 0$', 'Exact equation', ['$\\partial M/\\partial y = 2x = \\partial N/\\partial x$'], 'Find $F$ with $F_x = M$, $F_y = N$; the solution is $F = C$.'],
    ['ode-6', "$y'' + y = u(t - 2)$, with $y(0) = 0$, $y'(0) = 0$", 'Laplace transform', ['A switched (step) input', 'Initial conditions given at $t = 0$'], 'The transform turns the step into $e^{-2s}/s$ and uses the initial conditions directly.'],
    ['ode-7', '$\\frac{dT}{dt} = -k\\,(T - 20)$', 'Separation of variables', ['Rate depends only on $T$'], 'Separate: $\\frac{dT}{T - 20} = -k\\,dt$.'],
  ],
  data_structures: [
    ['ds-1', 'Check whether every bracket in an expression is closed in the right order.', 'Stack', ['The most recent opening bracket must close first (last in, first out)'], 'Push openings, pop on each closing and compare.'],
    ['ds-2', 'Tasks keep arriving; repeatedly take the one with the earliest deadline.', 'Heap (priority queue)', ['Repeatedly extract the minimum while inserting'], 'Both operations are $O(\\log n)$.'],
    ['ds-3', 'Count how often each word occurs in a long text.', 'Hash map', ['Look up by key, order does not matter'], 'Expected $O(1)$ per word.'],
    ['ds-4', 'Suggest every stored word that starts with what the user has typed so far.', 'Trie', ['Queries by prefix'], 'Walk down the prefix, then list the subtree.'],
    ['ds-5', 'Links between computers are added one by one; answer "are these two connected?" after each.', 'Union-find', ['Merging groups and asking whether two items share a group'], 'Near-constant time per union and find.'],
    ['ds-6', 'Keep a changing set of numbers and answer "what is the smallest element at least x?"', 'Balanced search tree', ['Ordered queries with inserts and deletes'], 'A ceiling query in $O(\\log n)$.'],
    ['ds-7', 'Serve print jobs in the order they arrive.', 'Queue', ['First in, first out'], 'Enqueue on arrival, dequeue to print.'],
  ],
  algorithms: [
    ['alg2-1', 'The fewest moves a chess knight needs to get from one square to another.', 'Breadth-first search', ['Shortest path where every move costs the same'], 'BFS visits squares in order of distance.'],
    ['alg2-2', 'The cheapest route through a road network where each road has a positive toll.', "Dijkstra's algorithm", ['Shortest path with non-negative weights'], 'Weights differ, so plain BFS is not enough.'],
    ['alg2-3', 'Order university courses so every prerequisite comes before the course that needs it.', 'Topological sort', ['Dependencies form a directed acyclic graph'], "Kahn's algorithm or a DFS finishing order."],
    ['alg2-4', 'The longest substring of a string with no repeated character.', 'Sliding window', ['A contiguous range that grows and shrinks'], 'Move the right end, shrink from the left on a repeat.'],
    ['alg2-5', 'In a sorted array, find two numbers that add up to a target.', 'Two pointers', ['Sorted input', 'A pair condition that moves monotonically'], 'Move the left pointer up or the right pointer down depending on the sum.'],
    ['alg2-6', 'The smallest ship capacity that delivers all packages, in order, within D days.', 'Binary search', ['If a capacity works, every larger one works too'], 'Binary search on the answer with a greedy feasibility check.'],
    ['alg2-7', 'The number of ways to climb n stairs taking 1 or 2 steps at a time.', 'Dynamic programming', ['Overlapping subproblems: ways(n) = ways(n-1) + ways(n-2)'], 'Build up from small n.'],
    ['alg2-8', 'The largest number of meetings that fit in one room without overlapping.', 'Greedy', ['A locally best choice (earliest finish) is provably safe'], 'Sort by end time and take each meeting that fits.'],
  ],
  circuits: [
    ['cir-1', 'Find the current through a load resistor that will be swapped for several different values.', 'Thévenin equivalent', ['The rest of the circuit stays the same while the load changes'], 'Reduce everything else to $V_{th}$ and $R_{th}$ once.'],
    ['cir-2', 'Two independent sources drive a linear network; you are asked how much of one voltage each source causes.', 'Superposition', ['Linear circuit', 'Contribution of each source asked for separately'], 'Switch off all but one source at a time and add the results.'],
    ['cir-3', 'Find the current in an RLC circuit driven by a 50 Hz sinusoid, in steady state.', 'Phasor analysis', ['Sinusoidal source', 'Steady state, not the transient'], 'Replace R, L, C by impedances and solve like DC with complex numbers.'],
    ['cir-4', 'A circuit with five nodes and only current sources.', 'Nodal analysis', ['Current sources fit node equations directly', 'Fewer node unknowns than loops'], 'Write KCL at each non-reference node.'],
    ['cir-5', 'A planar circuit with three loops and voltage sources in each.', 'Mesh analysis', ['Voltage sources fit loop equations directly'], 'Write KVL around each mesh.'],
    ['cir-6', 'The output voltage across the lower of two resistors in series with a source.', 'Voltage divider', ['Two series elements and one source'], '$V_{out} = V\\,R_2/(R_1 + R_2)$.'],
    ['cir-7', 'The equivalent resistance of a ladder of resistors fed by one source.', 'Series and parallel reduction', ['Only resistors, combinable step by step'], 'Combine from the far end towards the source.'],
  ],
  distributions: [
    ['dist-1', 'The number of heads in 20 tosses of a fair coin.', 'Binomial', ['A fixed number of independent trials, each success or failure'], '$n = 20$, $p = 0.5$.'],
    ['dist-2', 'The number of emails arriving in an hour, at an average of 4 per hour.', 'Poisson', ['Counts of independent events in an interval at a known average rate'], '$\\lambda = 4$.'],
    ['dist-3', 'The waiting time until the next decay of a radioactive sample.', 'Exponential', ['A continuous waiting time with a constant rate, memoryless'], 'Time between Poisson events.'],
    ['dist-4', 'The number of attempts until the first success, each with chance 0.1.', 'Geometric', ['Counting trials until the first success'], '$P(X = k) = 0.9^{k-1}\\cdot0.1$.'],
    ['dist-5', 'The number of aces in a 5-card hand dealt from one deck.', 'Hypergeometric', ['Sampling without replacement from a finite population'], 'Draws are not independent, so not binomial.'],
    ['dist-6', 'The mean height of 400 randomly chosen students.', 'Normal', ['A mean of many independent values (central limit theorem)'], 'The sample mean is approximately normal.'],
    ['dist-7', 'A point chosen at random on a 10 m rope, every position equally likely.', 'Uniform', ['Equal likelihood over an interval'], 'Density $1/10$ on $[0, 10]$.'],
  ],
};

function build(): ChoiceItem[] {
  const out: ChoiceItem[] = [];
  for (const family of STRATEGY_FAMILIES) {
    for (const [id, prompt, method, cues, explanation] of RAW[family.id] ?? []) {
      const answer = family.methods.indexOf(method);
      if (answer < 0) throw new Error(`Strategy item ${id}: unknown method ${method}`);
      out.push({ id, kind: 'choice', category: family.id, prompt, options: [...family.methods], answer, cues, explanation });
    }
  }
  return out;
}

export const STRATEGY_ITEMS: readonly ChoiceItem[] = build();

export function strategyFamily(id: string) {
  return STRATEGY_FAMILIES.find((f) => f.id === id) ?? null;
}
