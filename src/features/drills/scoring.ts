import type { Evidence } from '@/features/knowledge/model';

import { graphItem, LITERACY_CATEGORIES, LITERACY_ITEMS, seededRandom } from './literacy';
import { STRATEGY_FAMILIES, STRATEGY_ITEMS } from './strategy';
import type { ChoiceItem, DrillItem, DrillKind, EstimateItem, NumericItem } from './types';

// ---- Answer parsing and scoring -------------------------------------------------

/**
 * Reads a typed number: "0.25", "0,25", "-3", "1/4", "3e8", "3 × 10^8",
 * "3*10^8", "2.5k" is not accepted. Returns null when it is not a number.
 */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/\s+/g, '').replace(/−/g, '-');
  if (!t) return null;
  const sci = /^(-?\d+(?:[.,]\d+)?)(?:[x×*·]10\^(-?\d+))$/i.exec(t);
  if (sci) return Number(sci[1]!.replace(',', '.')) * 10 ** Number(sci[2]);
  const frac = /^(-?\d+(?:[.,]\d+)?)\/(\d+(?:[.,]\d+)?)$/.exec(t);
  if (frac) {
    const d = Number(frac[2]!.replace(',', '.'));
    return d === 0 ? null : Number(frac[1]!.replace(',', '.')) / d;
  }
  if (!/^-?(\d+([.,]\d*)?|[.,]\d+)(e-?\d+)?$/i.test(t)) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export function scoreChoice(item: ChoiceItem, selected: number | null): number {
  return selected === item.answer ? 1 : 0;
}

export function scoreNumeric(item: NumericItem, value: number | null): number {
  if (value == null) return 0;
  // A tiny relative margin absorbs rounding in typed decimals.
  const tol = Math.max(item.tolerance, Math.abs(item.answer) * 1e-9);
  return Math.abs(value - item.answer) <= tol ? 1 : 0;
}

/** Full credit within the item's factor, half within its square, none beyond or for a non-positive guess. */
export function scoreEstimate(item: EstimateItem, value: number | null): number {
  if (value == null || !(value > 0) || !(item.answer > 0)) return 0;
  const ratio = Math.max(value / item.answer, item.answer / value);
  if (ratio <= item.factor) return 1;
  if (ratio <= item.factor * item.factor) return 0.5;
  return 0;
}

export type Justification = 'yes' | 'partly' | 'no' | 'skipped';

/**
 * Strategy recognition rewards the reason, not a lucky pick: a correct
 * method only reaches the success line (0.8) when the reason named the
 * deciding feature. A wrong method scores 0 whatever the reason.
 */
export const JUSTIFICATION_CREDIT: Record<Justification, number> = { yes: 1, partly: 0.85, no: 0.6, skipped: 0.6 };

export function scoreStrategy(correct: boolean, justification: Justification): number {
  return correct ? JUSTIFICATION_CREDIT[justification] : 0;
}

/** Display text of the expected answer. */
export function expectedText(item: DrillItem): string {
  switch (item.kind) {
    case 'choice':
      return item.options[item.answer] ?? '';
    case 'numeric':
      return `${item.answer}${item.unit ? ` ${item.unit}` : ''}`;
    case 'estimate':
      return `about ${formatMagnitude(item.answer)} ${item.unit}`;
  }
}

/** 72 → "72", 3.15e7 → "3.2 × 10^7", 0.001 → "1 × 10^-3". */
export function formatMagnitude(n: number): string {
  if (n === 0 || !Number.isFinite(n)) return String(n);
  const abs = Math.abs(n);
  if (abs >= 0.01 && abs < 10_000) return String(Number(n.toPrecision(2)));
  const exp = Math.floor(Math.log10(abs));
  const mantissa = Number((n / 10 ** exp).toPrecision(2));
  return `${mantissa} × 10^${exp}`;
}

// ---- Sessions -----------------------------------------------------------------

export function categoriesFor(kind: DrillKind) {
  return kind === 'strategy' ? STRATEGY_FAMILIES : LITERACY_CATEGORIES;
}

export function categoryLabel(kind: DrillKind, id: string): string {
  return categoriesFor(kind).find((c) => c.id === id)?.label ?? id;
}

function shuffle<T>(list: readonly T[], rand: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * A practice session: items from the chosen categories, shuffled within each
 * category and then interleaved (one from each category in turn), so the
 * student has to recognise which kind each item is. Graph items are
 * generated fresh from the seed. The same seed gives the same session.
 */
export function buildSession(opts: { kind: DrillKind; categories: readonly string[]; length: number; seed: number }): DrillItem[] {
  const rand = seededRandom(opts.seed);
  const all = categoriesFor(opts.kind).map((c) => c.id);
  const chosen = opts.categories.filter((c) => all.includes(c));
  const cats = chosen.length ? chosen : all;
  const bank: readonly DrillItem[] = opts.kind === 'strategy' ? STRATEGY_ITEMS : LITERACY_ITEMS;
  const pools = shuffle(cats, rand).map((cat) => {
    if (cat === 'graphs') {
      const seen = new Set<string>();
      const items: DrillItem[] = [];
      for (let i = 0; i < opts.length * 3 && items.length < opts.length; i++) {
        const g = graphItem(rand);
        if (!seen.has(g.id)) {
          seen.add(g.id);
          items.push(g);
        }
      }
      return items;
    }
    return shuffle(
      bank.filter((i) => i.category === cat),
      rand,
    );
  });
  const out: DrillItem[] = [];
  for (let round = 0; out.length < opts.length && pools.some((p) => p.length > round); round++) {
    for (const p of pools) {
      if (out.length >= opts.length) break;
      const item = p[round];
      if (item) out.push(item);
    }
  }
  return out;
}

// ---- Recognition versus execution ----------------------------------------------------

export type SkillSplit = {
  recognition: { count: number; mean: number | null };
  execution: { count: number; mean: number | null };
  note: string | null;
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/**
 * Strategy recognition (choosing a method) and execution (carrying it out)
 * are tracked separately: "strategy" evidence against "procedure" evidence
 * on the same concept. A note appears only when both have at least two
 * observations and differ by more than 0.25.
 */
export function recognitionVsExecution(evidence: readonly Pick<Evidence, 'kind' | 'outcome'>[]): SkillSplit {
  const rec = evidence.filter((e) => e.kind === 'strategy').map((e) => e.outcome);
  const exe = evidence.filter((e) => e.kind === 'procedure').map((e) => e.outcome);
  const r = mean(rec);
  const x = mean(exe);
  let note: string | null = null;
  if (rec.length >= 2 && exe.length >= 2 && r != null && x != null) {
    if (r - x > 0.25) note = 'You choose the right method more often than you carry it out. Practise working problems through to the end.';
    else if (x - r > 0.25) note = 'You can carry out methods once chosen; choosing is the weaker step. Practise with mixed problems.';
  }
  return { recognition: { count: rec.length, mean: r }, execution: { count: exe.length, mean: x }, note };
}
