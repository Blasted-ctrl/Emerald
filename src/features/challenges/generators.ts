import { seededRandom } from '@/features/drills/literacy';
import { STRATEGY_ITEMS } from '@/features/drills/strategy';
import type { ChoiceItem, DrillItem, NumericItem } from '@/features/drills/types';

/**
 * The daily challenge: a short, self-contained set of problems, the same for
 * everyone on a given day and difficulty, checked on the device. Every answer
 * is computed in closed form here, so the check is exact (within a stated
 * tolerance) and needs no AI server. There is no streak and nothing is lost
 * by skipping a day.
 */

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const DIFFICULTY_LABELS: Record<Difficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
export const DIFFICULTY_BLURB: Record<Difficulty, string> = {
  easy: 'Four warm-ups: derivatives, equations, units and averages',
  medium: 'Five problems: chain rule, integrals, systems, series, circuits and a method choice',
  hard: 'Six problems: integration by parts, RC charging, Taylor, probability, Bayes and a method choice',
};

/** A challenge counts as solved at this share of full credit. */
export const SOLVED_SHARE = 0.8;

type Rand = () => number;
type Gen = (r: Rand) => NumericItem;

const int = (r: Rand, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T,>(r: Rand, list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

const numeric = (id: string, category: string, prompt: string, answer: number, tolerance: number, explanation: string, unit?: string): NumericItem => ({
  id,
  kind: 'numeric',
  category,
  prompt,
  answer,
  tolerance,
  explanation,
  ...(unit ? { unit } : {}),
});

// ---- Easy ----------------------------------------------------------------------------

const powerRule: Gen = (r) => {
  const a = int(r, 2, 5);
  const n = int(r, 2, 4);
  const x0 = int(r, 1, 3);
  const ans = a * n * x0 ** (n - 1);
  return numeric(
    `power-${a}-${n}-${x0}`,
    'calculus',
    `Let $f(x) = ${a}x^{${n}}$. Find $f'(${x0})$.`,
    ans,
    0,
    `Power rule: $f'(x) = ${a * n}x^{${n - 1}}$, so $f'(${x0}) = ${a * n}\\cdot ${x0}^{${n - 1}} = ${ans}$.`,
  );
};

const linearEquation: Gen = (r) => {
  const a = int(r, 2, 9);
  const x = int(r, -6, 9);
  const b = int(r, -9, 9) || 4;
  const c = a * x + b;
  return numeric(
    `linear-${a}-${b}-${c}`,
    'algebra',
    `Solve $${a}x ${b < 0 ? '-' : '+'} ${Math.abs(b)} = ${c}$ for $x$.`,
    x,
    0,
    `Subtract ${b} and divide by ${a}: $x = (${c} ${b < 0 ? '+' : '-'} ${Math.abs(b)})/${a} = ${x}$.`,
  );
};

const unitPrefix: Gen = (r) => {
  const cases = [
    { from: 'mA', to: 'A', f: 1e-3 },
    { from: 'kΩ', to: 'Ω', f: 1e3 },
    { from: 'µF', to: 'nF', f: 1e3 },
    { from: 'cm', to: 'm', f: 1e-2 },
    { from: 'ms', to: 's', f: 1e-3 },
  ] as const;
  const c = pick(r, cases);
  const v = int(r, 12, 980);
  const ans = Number((v * c.f).toPrecision(12));
  return numeric(
    `units-${c.from}-${v}`,
    'units',
    `Convert $${v}$ ${c.from} to ${c.to}.`,
    ans,
    Math.abs(ans) * 1e-9,
    `1 ${c.from} = ${c.f} ${c.to}, so ${v} ${c.from} = ${ans} ${c.to}.`,
    c.to,
  );
};

const mean: Gen = (r) => {
  const xs = Array.from({ length: 5 }, () => int(r, 2, 40));
  const sum = xs.reduce((a, b) => a + b, 0);
  const ans = sum / 5;
  return numeric(`mean-${xs.join('-')}`, 'statistics', `Find the mean of $${xs.join(', ')}$.`, ans, 0.005, `The sum is ${sum}; divided by 5 that is ${ans}.`);
};

// ---- Medium --------------------------------------------------------------------------

const chainRule: Gen = (r) => {
  const a = int(r, 1, 3);
  const b = int(r, 1, 3);
  const n = int(r, 2, 4);
  const ans = n * a * b ** (n - 1);
  return numeric(
    `chain-${a}-${b}-${n}`,
    'calculus',
    `Let $g(x) = (${a === 1 ? '' : a}x + ${b})^{${n}}$. Find $g'(0)$.`,
    ans,
    0,
    `Chain rule: $g'(x) = ${n}(${a === 1 ? '' : a}x + ${b})^{${n - 1}}\\cdot ${a}$. At $x = 0$: $${n}\\cdot ${b}^{${n - 1}}\\cdot ${a} = ${ans}$.`,
  );
};

const definiteIntegral: Gen = (r) => {
  const p = int(r, 1, 6);
  const q = int(r, -4, 6);
  const k = int(r, 1, 4);
  const ans = (p * k * k) / 2 + q * k;
  return numeric(
    `integral-${p}-${q}-${k}`,
    'calculus',
    `Evaluate $\\displaystyle\\int_0^{${k}} (${p}x ${q < 0 ? '-' : '+'} ${Math.abs(q)})\\,dx$.`,
    ans,
    1e-9,
    `An antiderivative is $\\tfrac{${p}}{2}x^2 ${q < 0 ? '-' : '+'} ${Math.abs(q)}x$; at $x = ${k}$ it is $${(p * k * k) / 2} ${q < 0 ? '-' : '+'} ${Math.abs(q * k)} = ${ans}$, and 0 at $x = 0$.`,
  );
};

const linearSystem: Gen = (r) => {
  const x = int(r, -4, 6);
  const y = int(r, -4, 6);
  let a1 = int(r, 1, 5);
  const b1 = int(r, 1, 5);
  const a2 = int(r, 1, 5);
  const b2 = -int(r, 1, 5);
  if (a1 * b2 - a2 * b1 === 0) a1 += 1;
  const c1 = a1 * x + b1 * y;
  const c2 = a2 * x + b2 * y;
  return numeric(
    `system-${a1}-${b1}-${a2}-${b2}-${c1}-${c2}`,
    'algebra',
    `Solve for $x$: $\\begin{cases} ${a1}x + ${b1}y = ${c1} \\\\ ${a2}x - ${-b2}y = ${c2} \\end{cases}$`,
    x,
    1e-9,
    `Eliminate $y$ (or use Cramer's rule): $x = \\dfrac{${c1}\\cdot(${b2}) - ${b1}\\cdot ${c2}}{${a1}\\cdot(${b2}) - ${b1}\\cdot ${a2}} = ${x}$, and then $y = ${y}$.`,
  );
};

const geometricSeries: Gen = (r) => {
  const a = int(r, 1, 9);
  const m = int(r, 2, 5);
  const ans = (a * m) / (m - 1);
  return numeric(
    `geometric-${a}-${m}`,
    'series',
    `Find $\\displaystyle\\sum_{k=0}^{\\infty} ${a}\\left(\\tfrac{1}{${m}}\\right)^k$.`,
    round(ans, 6),
    0.01,
    `A geometric series with ratio $1/${m}$ (less than 1 in size) converges to $\\dfrac{${a}}{1 - 1/${m}} = \\dfrac{${a * m}}{${m - 1}} \\approx ${round(ans, 3)}$.`,
  );
};

const resistorPower: Gen = (r) => {
  const v = pick(r, [3, 5, 9, 12, 15, 24]);
  const R = pick(r, [10, 22, 47, 100, 220]);
  const ans = (v * v) / R;
  return numeric(
    `watts-${v}-${R}`,
    'circuits',
    `A ${v} V source is connected across a ${R} Ω resistor. How much power does the resistor dissipate?`,
    round(ans, 6),
    Math.max(0.005, ans * 0.01),
    `$P = V^2/R = ${v}^2/${R} = ${round(ans, 3)}$ W.`,
    'W',
  );
};

// ---- Hard ----------------------------------------------------------------------------

const byParts: Gen = (r) => {
  const k = int(r, 1, 3);
  const ans = (k - 1) * Math.exp(k) + 1;
  return numeric(
    `byparts-${k}`,
    'calculus',
    `Evaluate $\\displaystyle\\int_0^{${k}} x e^{x}\\,dx$ to 3 decimal places.`,
    round(ans, 6),
    0.002,
    `By parts with $u = x$, $dv = e^x dx$: $\\int x e^x dx = (x - 1)e^x$. From 0 to ${k}: $(${k} - 1)e^{${k}} - (0 - 1) = ${k - 1}e^{${k}} + 1 \\approx ${round(ans, 3)}$.`,
  );
};

const rcCharging: Gen = (r) => {
  const R = pick(r, [1, 2.2, 4.7, 10]);
  const C = pick(r, [10, 22, 47, 100]);
  const p = pick(r, [0.5, 0.63, 0.9, 0.95]);
  const tauMs = R * C; // kΩ × µF = ms
  const ans = -tauMs * Math.log(1 - p);
  return numeric(
    `rc-${R}-${C}-${p}`,
    'circuits',
    `A ${R} kΩ resistor charges an uncharged ${C} µF capacitor from a fixed supply. How long until the capacitor reaches ${Math.round(p * 100)}% of the supply voltage? Give the time in milliseconds.`,
    round(ans, 6),
    Math.max(0.01, ans * 0.01),
    `$v(t) = V(1 - e^{-t/RC})$ with $RC = ${R}\\,\\text{k}\\Omega \\times ${C}\\,\\mu\\text{F} = ${round(tauMs, 3)}$ ms. Setting $1 - e^{-t/RC} = ${p}$ gives $t = -RC\\ln(1 - ${p}) \\approx ${round(ans, 2)}$ ms.`,
    'ms',
  );
};

const taylor: Gen = (r) => {
  const h = pick(r, [0.1, 0.2, 0.3, 0.4, 0.5]);
  const ans = 1 + h + (h * h) / 2;
  return numeric(
    `taylor-${h}`,
    'series',
    `Use the second-order Taylor polynomial of $e^x$ about $0$ to approximate $e^{${h}}$. Give 4 decimal places.`,
    round(ans, 6),
    1e-4,
    `$e^x \\approx 1 + x + x^2/2$, so $e^{${h}} \\approx 1 + ${h} + ${round((h * h) / 2, 4)} = ${round(ans, 4)}$. The true value is $${round(Math.exp(h), 4)}$; the error is about $h^3/6$.`,
  );
};

const diceSum: Gen = (r) => {
  const s = int(r, 3, 11);
  const ways = 6 - Math.abs(7 - s);
  const ans = ways / 36;
  return numeric(
    `dice-${s}`,
    'probability',
    `Two fair six-sided dice are rolled. What is the probability that the total is ${s}? Give a decimal or a fraction.`,
    ans,
    0.001,
    `${ways} of the 36 equally likely outcomes total ${s}, so the probability is $${ways}/36 \\approx ${round(ans, 4)}$.`,
  );
};

const bayes: Gen = (r) => {
  const prev = pick(r, [0.01, 0.02, 0.05, 0.1]);
  const sens = pick(r, [0.9, 0.95, 0.99]);
  const spec = pick(r, [0.9, 0.95, 0.98]);
  const pPos = sens * prev + (1 - spec) * (1 - prev);
  const ans = (sens * prev) / pPos;
  return numeric(
    `bayes-${prev}-${sens}-${spec}`,
    'probability',
    `A condition affects ${round(prev * 100, 1)}% of people. A test detects it ${round(sens * 100, 1)}% of the time when present and gives a false positive ${round((1 - spec) * 100, 1)}% of the time when absent. Someone tests positive. What is the probability they have the condition? Give 3 decimal places.`,
    round(ans, 6),
    0.005,
    `Bayes: $P(C \\mid +) = \\dfrac{${sens}\\cdot ${prev}}{${sens}\\cdot ${prev} + ${round(1 - spec, 3)}\\cdot ${round(1 - prev, 3)}} \\approx ${round(ans, 3)}$. A rare condition keeps the answer low even with a good test.`,
  );
};

const EASY: readonly Gen[] = [powerRule, linearEquation, unitPrefix, mean];
const MEDIUM: readonly Gen[] = [chainRule, definiteIntegral, linearSystem, geometricSeries, resistorPower];
const HARD: readonly Gen[] = [byParts, rcCharging, taylor, diceSum, bayes];

/** Stable 32-bit hash of a string (FNV-1a). */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** "2026-12-03" in local time. */
export function dateKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shuffled<T>(r: Rand, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** The challenge for a day and difficulty; the same inputs always give the same items. */
export function dailyChallenge(day: string, difficulty: Difficulty): DrillItem[] {
  const r = seededRandom(hashSeed(`${day}:${difficulty}`));
  const take = (gens: readonly Gen[], n: number) => shuffled(r, gens).slice(0, n).map((g) => g(r));
  const method = (): ChoiceItem => pick(r, STRATEGY_ITEMS);
  if (difficulty === 'easy') return take(EASY, 4);
  if (difficulty === 'medium') return [...take(MEDIUM, 4), method()];
  return [...take(HARD, 4), ...take(MEDIUM, 1), method()];
}

export const CHALLENGE_CATEGORY_LABELS: Record<string, string> = {
  calculus: 'Calculus',
  algebra: 'Algebra',
  units: 'Units',
  statistics: 'Statistics',
  series: 'Series',
  circuits: 'Circuits',
  probability: 'Probability',
};
