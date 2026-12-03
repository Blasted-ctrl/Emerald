import { analyzeFilter, analyzeOpAmp, FILTER_LABELS, formatHz, opAmpUsesV2, response } from './engines/analog';
import { simulateCache } from './engines/cache';
import { convolutionPeak } from './engines/convolution';
import { knapsackTable, lcsTable } from './engines/dp';
import { HARMONIC_PATTERN_LABELS, harmonicPattern, pulseArea, type HarmonicPattern } from './engines/fourier';
import { runGraph } from './engines/graph';
import { runHash } from './engines/hashing';
import { POLICY_LABELS, simulateHeap } from './engines/heap';
import { classifyLinearSystem, eigen2, type Mat2 } from './engines/linear';
import { simulateLru } from './engines/lru';
import { simulatePaging } from './engines/paging';
import { analyzeCircuit, analyzeMsd, DAMPING_LABELS, type DampingType } from './engines/physics';
import { simulatePipeline } from './engines/pipeline';
import { formatNumber } from './engines/plot';
import { runRecursion } from './engines/recursion';
import { aliasFrequency } from './engines/sampling';
import { arrayTrace } from './engines/sorting';
import { TAYLOR_LABELS, taylorReport } from './engines/taylor';
import { variableValue, type Visualization } from './schema';
import { opAmpParams } from './summary';

/**
 * Prediction Lab: before running an experiment the student commits to an
 * outcome and a reason. Outcomes are computed by the same deterministic
 * engines the renderers use, so the comparison is exact and repeatable.
 */

export type PredictionSpec =
  | { id: string; question: string; kind: 'choice'; options: { value: string; label: string }[] }
  | { id: string; question: string; kind: 'number'; unit: string; /** Allowed absolute error. */ tolerance: number };

export type Prediction = { value: string } | { value: number };

export type Outcome = {
  /** Machine value compared with the prediction. */
  value: string | number;
  /** How the result reads to the student, e.g. "Underdamped (zeta = 0.15)". */
  label: string;
  /** Why it came out this way, in one or two sentences. */
  why: string;
};

export type PredictionTask = { spec: PredictionSpec; outcome: Outcome };

/** Shortest reason accepted: a few words, not a single token. */
export const MIN_REASON_WORDS = 3;

export function reasonIsSubstantive(reason: string): boolean {
  return reason.trim().split(/\s+/).filter((w) => w.length > 1).length >= MIN_REASON_WORDS;
}

const DAMPING_OPTIONS: { value: DampingType; label: string }[] = [
  { value: 'undamped', label: DAMPING_LABELS.undamped },
  { value: 'underdamped', label: DAMPING_LABELS.underdamped },
  { value: 'critical', label: DAMPING_LABELS.critical },
  { value: 'overdamped', label: DAMPING_LABELS.overdamped },
];

const fmt = (x: number, d = 3) => (Math.abs(x) >= 1000 ? x.toFixed(0) : x.toPrecision(d));

function matrixOf(viz: Visualization): Mat2 {
  return [variableValue(viz, 'a'), variableValue(viz, 'b'), variableValue(viz, 'c'), variableValue(viz, 'd')];
}

/** The prediction question for an experiment, with its true outcome; null when there is none. */
export function predictionTask(viz: Visualization): PredictionTask | null {
  switch (viz.type) {
    case 'mass-spring-damper': {
      const a = analyzeMsd({ m: variableValue(viz, 'm', 1), c: variableValue(viz, 'c'), k: variableValue(viz, 'k', 1) });
      return {
        spec: { id: 'damping-type', question: 'How will the mass return to rest?', kind: 'choice', options: DAMPING_OPTIONS },
        outcome: {
          value: a.type,
          label: `${DAMPING_LABELS[a.type]} (ζ = ${fmt(a.zeta)})`,
          why: `ζ = c / (2√(km)) = ${fmt(a.zeta)}. Below 1 the mass overshoots and oscillates, exactly 1 is the fastest return without overshoot, above 1 it creeps back.`,
        },
      };
    }
    case 'rlc': {
      const p = { R: variableValue(viz, 'R', 1), L: variableValue(viz, 'L', 1), C: variableValue(viz, 'C', 1), V: variableValue(viz, 'V', 1) };
      const a = analyzeCircuit(viz.params.circuit, p);
      if (viz.params.circuit === 'rlc') {
        return {
          spec: { id: 'rlc-damping', question: 'Will the capacitor voltage overshoot the source?', kind: 'choice', options: DAMPING_OPTIONS },
          outcome: {
            value: a.type!,
            label: `${DAMPING_LABELS[a.type!]} (ζ = ${fmt(a.zeta!)})`,
            why: `ζ = (R/2)√(C/L) = ${fmt(a.zeta!)}. Only an underdamped circuit (ζ < 1) overshoots and rings.`,
          },
        };
      }
      const pct = 100 * (1 - Math.exp(-1));
      const what = viz.params.circuit === 'rc' ? 'capacitor voltage' : 'current';
      return {
        spec: {
          id: 'one-tau',
          question: `After one time constant (τ = ${fmt(a.tau!)} ms), what percentage of its final value has the ${what} reached?`,
          kind: 'number',
          unit: '%',
          tolerance: 2,
        },
        outcome: {
          value: Math.round(pct * 10) / 10,
          label: `${pct.toFixed(1)} %`,
          why: `At t = τ the response is 1 - e^-1 ≈ 63.2 % of its final value, whatever R, L, C or V are.`,
        },
      };
    }
    case 'sorting': {
      const { algorithm, values, target } = viz.params;
      const tr = arrayTrace(algorithm, values, target);
      if (algorithm === 'linear-search' || algorithm === 'binary-search') {
        return {
          spec: { id: 'probes', question: `How many probes will ${algorithm === 'binary-search' ? 'binary' : 'linear'} search make to look for ${target}?`, kind: 'number', unit: 'probes', tolerance: 0 },
          outcome: {
            value: tr.stats.comparisons,
            label: `${tr.stats.comparisons} probes, ${tr.foundAt! >= 0 ? `found at ${tr.foundAt}` : 'not found'}`,
            why:
              algorithm === 'binary-search'
                ? `Each probe halves the window, so ${values.length} values need at most ${Math.floor(Math.log2(values.length)) + 1} probes.`
                : 'Linear search checks values in order until it finds the target or runs out.',
          },
        };
      }
      if (algorithm === 'merge') {
        return {
          spec: { id: 'comparisons', question: `How many comparisons will merge sort make on these ${values.length} values?`, kind: 'number', unit: 'comparisons', tolerance: 0 },
          outcome: {
            value: tr.stats.comparisons,
            label: `${tr.stats.comparisons} comparisons`,
            why: 'Merging two runs takes at most one comparison per element written, minus one; a run that empties early saves the rest.',
          },
        };
      }
      return {
        spec: { id: 'swaps', question: `How many swaps will ${algorithm === 'quick' ? 'quicksort' : `${algorithm} sort`} make on these values?`, kind: 'number', unit: 'swaps', tolerance: 0 },
        outcome: {
          value: tr.stats.swaps,
          label: `${tr.stats.swaps} swaps`,
          why:
            algorithm === 'quick'
              ? 'Lomuto partitioning swaps each element not greater than the pivot into the low side (skipping swaps of an element with itself), then places the pivot.'
              : 'Each adjacent swap fixes exactly one inversion (a pair in the wrong order), so the swaps equal the number of inversions.',
        },
      };
    }
    case 'lru': {
      const tr = simulateLru(viz.params.capacity, viz.params.accesses);
      return {
        spec: { id: 'evictions', question: `With room for ${viz.params.capacity}, how many keys will be evicted?`, kind: 'number', unit: 'evictions', tolerance: 0 },
        outcome: {
          value: tr.evictions,
          label: `${tr.evictions} evictions (${tr.hits} hits, ${tr.misses} misses)`,
          why: 'A miss loads the key; once the cache is full, every further miss evicts the key used longest ago.',
        },
      };
    }
    case 'phase-portrait': {
      const cl = classifyLinearSystem(matrixOf(viz));
      return {
        spec: {
          id: 'stability',
          question: 'Will trajectories near the origin approach it, move away, or neither?',
          kind: 'choice',
          options: [
            { value: 'stable', label: 'Approach (stable)' },
            { value: 'unstable', label: 'Move away (unstable)' },
            { value: 'neutral', label: 'Neither (neutral)' },
          ],
        },
        outcome: {
          value: cl.stability,
          label: `${cl.stability === 'stable' ? 'Stable' : cl.stability === 'unstable' ? 'Unstable' : 'Neutral'} (trace ${fmt(cl.trace)}, det ${fmt(cl.det)})`,
          why: 'With det > 0 the sign of the trace decides: negative is stable, positive unstable, zero a centre. det < 0 is always a saddle, which is unstable.',
        },
      };
    }
    case 'matrix-2d': {
      const e = eigen2(matrixOf(viz));
      return {
        spec: {
          id: 'eigen-kind',
          question: 'What kind of eigenvalues does this matrix have?',
          kind: 'choice',
          options: [
            { value: 'real', label: 'Two different real' },
            { value: 'repeated', label: 'One repeated real' },
            { value: 'complex', label: 'Complex pair' },
          ],
        },
        outcome: {
          value: e.kind,
          label: e.kind === 'real' ? `Real: ${fmt(e.values[0])} and ${fmt(e.values[1])}` : e.kind === 'repeated' ? `Repeated: ${fmt(e.value)}` : `Complex: ${fmt(e.value.re)} ± ${fmt(e.value.im)}i`,
          why: 'The discriminant trace² - 4 det decides: positive gives two real eigenvalues, zero one repeated, negative a complex pair (the matrix rotates every direction).',
        },
      };
    }
    case 'fourier-series': {
      const pattern = harmonicPattern(viz.params.wave);
      return {
        spec: {
          id: 'harmonics',
          question: `Which harmonics make up the ${viz.params.wave} wave, and how fast do they fall off?`,
          kind: 'choice',
          options: (Object.keys(HARMONIC_PATTERN_LABELS) as HarmonicPattern[]).map((value) => ({ value, label: HARMONIC_PATTERN_LABELS[value] })),
        },
        outcome: {
          value: pattern,
          label: HARMONIC_PATTERN_LABELS[pattern],
          why: 'Square and triangle waves have half-wave symmetry (x(t + 1/2) = -x(t)), which cancels every even harmonic; the sawtooth does not. A jump makes the coefficients fall as 1/n; a corner without a jump (the triangle) as 1/n².',
        },
      };
    }
    case 'fourier-transform': {
      const w = variableValue(viz, 'w', 1);
      const f0 = viz.params.pulse === 'tone-burst' ? variableValue(viz, 'f0') : 0;
      const area = pulseArea(viz.params.pulse, w, f0);
      return {
        spec: { id: 'x-of-zero', question: 'What is the height of the spectrum at f = 0, X(0)?', kind: 'number', unit: 's', tolerance: Math.max(0.01, 0.03 * Math.abs(area)) },
        outcome: {
          value: Math.round(area * 1000) / 1000,
          label: `${formatNumber(area, 4)} s`,
          why: 'Put f = 0 into X(f) = ∫ x(t) e^(-i2πft) dt and the exponential becomes 1: X(0) is the area under the pulse.',
        },
      };
    }
    case 'sampling': {
      const f1 = variableValue(viz, 'f1');
      const fs = variableValue(viz, 'fs', 1);
      const fa = aliasFrequency(f1, fs);
      return {
        spec: { id: 'alias', question: `Sampled at ${formatNumber(fs, 4)} Hz, at what frequency will the ${formatNumber(f1, 4)} Hz tone appear?`, kind: 'number', unit: 'Hz', tolerance: 0.25 },
        outcome: {
          value: Math.round(fa * 1000) / 1000,
          label: `${formatNumber(fa, 4)} Hz`,
          why: `The samples of f and of f ± k·fs are identical, so a tone shows up at its distance from the nearest multiple of fs, never above fs / 2 = ${formatNumber(fs / 2, 4)} Hz.`,
        },
      };
    }
    case 'taylor': {
      const { fn } = viz.params;
      const n = Math.round(variableValue(viz, 'n'));
      const a = variableValue(viz, 'a');
      const x0 = variableValue(viz, 'x0');
      const r = taylorReport(fn, a, n, x0);
      const close = r.error <= 0.01;
      return {
        spec: {
          id: 'within-0.01',
          question: `Will the degree-${n} Taylor polynomial of ${TAYLOR_LABELS[fn]} about a = ${formatNumber(a, 3)} be within 0.01 of the function at x0 = ${formatNumber(x0, 3)}?`,
          kind: 'choice',
          options: [
            { value: 'yes', label: 'Yes, within 0.01' },
            { value: 'no', label: 'No, further off' },
          ],
        },
        outcome: {
          value: close ? 'yes' : 'no',
          label: `${close ? 'Yes' : 'No'}: the error is ${formatNumber(r.error, 3)}`,
          why: `The Lagrange bound here is ${formatNumber(r.bound, 3)}: the error shrinks like |x0 - a|^(n+1) / (n+1)! times the size of the next derivative${Number.isFinite(r.radius) ? `, but only while |x0 - a| is below the radius of convergence, ${formatNumber(r.radius, 3)}` : ''}.`,
        },
      };
    }
    case 'convolution': {
      const peak = convolutionPeak({ x: viz.params.x, wx: variableValue(viz, 'wx', 1), h: viz.params.h, wh: variableValue(viz, 'wh', 1) });
      return {
        spec: { id: 'peak', question: 'What is the largest value y(t) reaches?', kind: 'number', unit: 's', tolerance: Math.max(0.005, Math.round(0.03 * peak.value * 1000) / 1000) },
        outcome: {
          value: Math.round(peak.value * 1000) / 1000,
          label: `${formatNumber(peak.value, 4)} s, at t = ${formatNumber(peak.t, 3)} s`,
          why: 'y(t) is the area of the overlap of x(τ) with h flipped and slid to t, so it peaks where that overlap is largest: min(wx, wh) for two rectangles, and at the end of the rectangle when an exponential passes through one.',
        },
      };
    }
    case 'op-amp': {
      const config = viz.params.config;
      const p = opAmpParams(viz);
      const a = analyzeOpAmp(config, p);
      const peak = Math.round(a.peakOut * 1000) / 1000;
      return {
        spec: { id: 'peak-output', question: 'What will the peak output voltage |vout| be?', kind: 'number', unit: 'V', tolerance: Math.max(0.05, Math.round(peak * 2) / 100) },
        outcome: {
          value: peak,
          label: `${fmt(a.peakOut)} V${a.clips ? ' (clipped at the rail)' : ''}`,
          why:
            `The ideal gain is ${fmt(a.idealGain)}, and the finite open-loop gain scales it by Aβ / (1 + Aβ) = ${fmt(a.actualGain / a.idealGain, 6)} (β = ${fmt(a.beta)}), so a ${fmt(p.vin)} V sine peaks at ${fmt(Math.abs(a.actualGain) * p.vin)} V.` +
            (opAmpUsesV2(config) ? ` v2 adds a steady ${fmt(a.dcActual)} V offset.` : '') +
            (a.clips ? ` That makes ${fmt(a.peakUnclipped)} V, beyond the ±${fmt(p.vsat)} V rail, so the output clips there.` : ''),
        },
      };
    }
    case 'filter': {
      const kind = viz.params.kind;
      const p = { R: variableValue(viz, 'R', 1), C: variableValue(viz, 'C', 1), L: variableValue(viz, 'L', 1) };
      const f = Math.pow(10, variableValue(viz, 'logf', 3));
      const r = response(kind, p, f);
      const a = analyzeFilter(kind, p);
      const db = Math.round(r.db * 10) / 10;
      const ratio = fmt(f / a.fChar);
      return {
        spec: { id: 'tone-gain', question: `What is the gain in dB at the ${formatHz(f)} Hz test tone?`, kind: 'number', unit: 'dB', tolerance: 1 },
        outcome: {
          value: db,
          label: `${db.toFixed(1)} dB (|H| = ${fmt(r.mag)})`,
          why:
            a.Q == null
              ? `fc = 1/(2πRC) = ${formatHz(a.fChar)} Hz and the tone is ${ratio} × fc. The ${FILTER_LABELS[kind]} is −3 dB at fc and falls 20 dB per decade beyond it on its stop side.`
              : `f0 = 1/(2π√(LC)) = ${formatHz(a.fChar)} Hz, Q = ${fmt(a.Q)} and the tone is ${ratio} × f0. ` +
                (kind === 'rlc-band'
                  ? 'The band-pass is 0 dB at f0, −3 dB at the edges of the f0/Q band, then falls 20 dB per decade on each side.'
                  : kind === 'rlc-notch'
                    ? 'The notch is a zero at f0, −3 dB at the edges of the f0/Q band and close to 0 dB well outside it.'
                    : `Near f0 the gain peaks at about 20 log10 Q = ${fmt(20 * Math.log10(a.Q))} dB; beyond f0 it falls 40 dB per decade on the stop side.`),
        },
      };
    }
    case 'pipeline': {
      const { instructions, forwarding } = viz.params;
      const t = simulatePipeline(instructions, forwarding);
      const n = instructions.length;
      return {
        spec: { id: 'cycles', question: `How many clock cycles will these ${n} instructions take with forwarding ${forwarding ? 'on' : 'off'}?`, kind: 'number', unit: 'cycles', tolerance: 0 },
        outcome: {
          value: t.cycles,
          label: `${t.cycles} cycles (${t.stalls} stall, ${t.branchPenalty} branch penalty)`,
          why: `With no hazards, ${n} instructions take n + 4 = ${t.ideal} cycles, four of them to fill the pipeline. Each cycle an instruction waits in ID for an operand adds one, and a taken branch adds two because the two instructions fetched after it are flushed.`,
        },
      };
    }
    case 'cache': {
      const p = viz.params;
      const t = simulateCache(p, p.addresses);
      return {
        spec: { id: 'hits', question: `How many of these ${p.addresses.length} accesses will hit in the cache?`, kind: 'number', unit: 'hits', tolerance: 0 },
        outcome: {
          value: t.hits,
          label: `${t.hits} hits, ${t.misses} misses (${t.compulsory} cold, ${t.conflict} conflict, ${t.capacity} capacity)`,
          why: 'Addresses in the same block share a line, so a nearby address hits. Blocks that map to the same set compete for its ways and evict each other (conflict misses), even while other sets sit empty.',
        },
      };
    }
    case 'paging': {
      const p = viz.params;
      const t = simulatePaging(p, p.addresses);
      return {
        spec: { id: 'faults', question: `With ${p.frames} frames and ${p.policy === 'opt' ? 'optimal' : p.policy.toUpperCase()} replacement, how many page faults will there be?`, kind: 'number', unit: 'faults', tolerance: 0 },
        outcome: {
          value: t.faults,
          label: `${t.faults} page faults in ${p.addresses.length} references`,
          why: 'Only the page number matters: addresses on the same page share one frame. The first touch of every page faults; after that a fault happens only when the page was evicted to make room.',
        },
      };
    }
    case 'heap': {
      const { size, policy, operations } = viz.params;
      const t = simulateHeap(size, policy, operations);
      return {
        spec: { id: 'failed', question: `Under ${POLICY_LABELS[policy].toLowerCase()}, how many allocation requests will fail?`, kind: 'number', unit: 'requests', tolerance: 0 },
        outcome: {
          value: t.failed,
          label: `${t.failed} failed`,
          why: 'A request needs one free hole at least as big as itself. Where earlier blocks were placed decides which holes are left, so the total free space can be enough while no single hole is.',
        },
      };
    }
    case 'graph': {
      const { algorithm, directed, nodes, edges, start, target } = viz.params;
      const t = runGraph(algorithm, { directed, nodes, edges }, start, target);
      if (algorithm === 'dfs') {
        const last = t.order.at(-1) ?? start;
        return {
          spec: { id: 'dfs-last', question: `Which node will depth-first search from ${start} visit last?`, kind: 'choice', options: nodes.map((n) => ({ value: n, label: n })) },
          outcome: {
            value: last,
            label: `${last} (order ${t.order.join(' ')})`,
            why: 'DFS follows the first unvisited neighbour (alphabetically) as deep as it can and backs up only at a dead end, so the last node visited is the one reached last on that deep walk, not necessarily the farthest.',
          },
        };
      }
      const dijkstra = algorithm === 'dijkstra';
      const value = dijkstra ? t.distance : t.hops;
      return {
        spec: {
          id: dijkstra ? 'shortest-distance' : 'fewest-edges',
          question: dijkstra
            ? `What is the shortest distance from ${start} to ${target}? Enter -1 if it cannot be reached.`
            : `How many edges are on the path with the fewest edges from ${start} to ${target}? Enter -1 if it cannot be reached.`,
          kind: 'number',
          unit: dijkstra ? 'weight' : 'edges',
          tolerance: 0,
        },
        outcome: {
          value,
          label: t.path ? `${value} via ${t.path.join(' → ')}` : 'Unreachable (-1)',
          why: dijkstra
            ? 'Dijkstra finalises nodes in order of distance: the closest unfinished node cannot be reached more cheaply another way, because every other route passes a node at least as far away (weights are non-negative).'
            : 'BFS explores in rings (every node one edge away, then two, and so on), so it first reaches the target along a path with the fewest edges. Weights are ignored.',
        },
      };
    }
    case 'hash-table': {
      const { size, scheme, operations } = viz.params;
      const t = runHash(size, scheme, operations);
      return {
        spec: { id: 'collisions', question: `How many insertions will find their home slot (key mod ${size}) already taken?`, kind: 'number', unit: 'collisions', tolerance: 0 },
        outcome: {
          value: t.collisions,
          label: `${t.collisions} collisions, ${t.totalProbes} probes in all`,
          why: 'Keys collide when they leave the same remainder mod m, or when probing has already put an earlier key into another key’s home slot. Inserting a key that is already present is not counted.',
        },
      };
    }
    case 'recursion': {
      const { fn, n, memo } = viz.params;
      const memoised = memo && fn === 'fibonacci';
      const t = runRecursion(fn, n, memoised);
      const why = {
        factorial: 'Each call makes one smaller call until fact(0), so fact(n) makes n + 1 calls.',
        fibonacci: memoised
          ? 'With a memo each fib(k) is computed once; the second request for a value is answered from the memo, which still counts as a call: 2n - 1 calls for n ≥ 1.'
          : 'Each call above fib(1) makes two more, so the count grows like the Fibonacci numbers themselves: fib(n) makes 2 F(n+1) - 1 calls.',
        power: 'An even n halves and an odd n drops by one, so pow(n) makes 1 + ⌊log2 n⌋ + (the number of 1 bits in n) calls for n ≥ 1.',
        hanoi: 'hanoi(n) makes two calls for n - 1 disks, so the count doubles plus one per disk: 2^n - 1 calls and moves.',
      }[fn];
      return {
        spec: { id: 'calls', question: `How many calls will ${fn}(${n}) make in total, counting the first?`, kind: 'number', unit: 'calls', tolerance: 0 },
        outcome: { value: t.calls, label: `${t.calls} calls, deepest stack ${t.maxDepth}`, why },
      };
    }
    case 'dp': {
      const p = viz.params;
      if (p.problem === 'lcs') {
        const r = lcsTable(p.a, p.b);
        return {
          spec: { id: 'lcs-length', question: `How long is the longest common subsequence of ${p.a || '(empty)'} and ${p.b || '(empty)'}?`, kind: 'number', unit: 'characters', tolerance: 0 },
          outcome: {
            value: r.answer,
            label: `${r.answer}${r.lcs ? `, e.g. ${r.lcs}` : ''}`,
            why: 'Each cell answers the question for two prefixes: a match extends the diagonal answer by one; otherwise the better of dropping the last character of either string carries over.',
          },
        };
      }
      const r = knapsackTable(p.weights, p.values, p.capacity);
      return {
        spec: { id: 'knapsack-best', question: `What is the largest total value that fits within capacity ${p.capacity}?`, kind: 'number', unit: 'value', tolerance: 0 },
        outcome: {
          value: r.answer,
          label: `${r.answer}${r.items.length ? ` with items ${r.items.map((i) => i + 1).join(', ')}` : ''}`,
          why: 'Each cell is the best value from the first i items within capacity w: skip item i (the cell above) or take it and add its value to the best for the remaining capacity. Picking greedily by value or value per weight can miss this.',
        },
      };
    }
    default:
      return null;
  }
}

export type Grade = { correct: boolean; /** Signed error for numeric predictions. */ error: number | null };

export function gradePrediction(spec: PredictionSpec, prediction: Prediction, outcome: Outcome): Grade {
  if (spec.kind === 'choice') return { correct: prediction.value === outcome.value, error: null };
  const p = Number(prediction.value);
  const o = Number(outcome.value);
  if (!Number.isFinite(p)) return { correct: false, error: null };
  const error = p - o;
  return { correct: Math.abs(error) <= spec.tolerance + 1e-9, error };
}

export function predictionLabel(spec: PredictionSpec, prediction: Prediction): string {
  if (spec.kind === 'choice') return spec.options.find((o) => o.value === prediction.value)?.label ?? String(prediction.value);
  return `${prediction.value} ${spec.unit}`;
}

/** The parameters a prediction was made against, stored with it. */
export function predictionParams(viz: Visualization): Record<string, unknown> {
  const vars: Record<string, number> = {};
  for (const x of viz.variables) vars[x.name] = x.value;
  return { title: viz.title, variables: vars, ...('params' in viz ? { params: viz.params } : {}) };
}
