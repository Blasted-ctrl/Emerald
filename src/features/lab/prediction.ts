import { classifyLinearSystem, eigen2, type Mat2 } from './engines/linear';
import { simulateLru } from './engines/lru';
import { analyzeCircuit, analyzeMsd, DAMPING_LABELS, type DampingType } from './engines/physics';
import { arrayTrace } from './engines/sorting';
import { variableValue, type Visualization } from './schema';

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
