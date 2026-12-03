/**
 * Bottom-up dynamic programming on a table: longest common subsequence and
 * the 0/1 knapsack. Cells are filled in row order, each step recording the
 * cells it reads, so a player can show where every value comes from. The
 * traceback then walks back from the last cell to one optimal answer.
 */

export type Cell = [row: number, col: number];

export type DpStep = {
  cell: Cell;
  /** Cells this value was computed from. */
  deps: Cell[];
  value: number;
  /** LCS: diag (characters match), up or left. Knapsack: take or skip the row's item. */
  choice: 'diag' | 'up' | 'left' | 'take' | 'skip' | 'base';
  note: string;
};

export type DpResult = {
  /** values[r][c], including row 0 and column 0. */
  values: number[][];
  rowLabels: string[];
  colLabels: string[];
  steps: DpStep[];
  /** Cells on the traceback, from the last cell back to row 0 or column 0. */
  path: Cell[];
  answer: number;
  /** LCS: the subsequence found. Knapsack: chosen item indices (0-based), ascending. */
  lcs: string;
  items: number[];
};

export function lcsTable(a: string, b: string): DpResult {
  const m = a.length;
  const n = b.length;
  const T = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  const choice = Array.from({ length: m + 1 }, () => new Array<DpStep['choice']>(n + 1).fill('base'));
  const steps: DpStep[] = [];
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const ca = a[i - 1]!;
      const cb = b[j - 1]!;
      if (ca === cb) {
        T[i]![j] = T[i - 1]![j - 1]! + 1;
        choice[i]![j] = 'diag';
        steps.push({ cell: [i, j], deps: [[i - 1, j - 1]], value: T[i]![j]!, choice: 'diag', note: `${ca} = ${cb}: one more than the diagonal, ${T[i - 1]![j - 1]} + 1 = ${T[i]![j]}` });
      } else {
        const up = T[i - 1]![j]!;
        const left = T[i]![j - 1]!;
        const c = up >= left ? 'up' : 'left';
        T[i]![j] = Math.max(up, left);
        choice[i]![j] = c;
        steps.push({ cell: [i, j], deps: [[i - 1, j], [i, j - 1]], value: T[i]![j]!, choice: c, note: `${ca} ≠ ${cb}: the larger of above (${up}) and left (${left})` });
      }
    }
  }
  const path: Cell[] = [];
  let out = '';
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    path.push([i, j]);
    const c = choice[i]![j]!;
    if (c === 'diag') {
      out = a[i - 1] + out;
      i--;
      j--;
    } else if (c === 'up') i--;
    else j--;
  }
  path.push([i, j]);
  return { values: T, rowLabels: ['', ...a], colLabels: ['', ...b], steps, path, answer: T[m]![n]!, lcs: out, items: [] };
}

export function knapsackTable(weights: readonly number[], values: readonly number[], capacity: number): DpResult {
  const k = Math.min(weights.length, values.length);
  const T = Array.from({ length: k + 1 }, () => new Array<number>(capacity + 1).fill(0));
  const take = Array.from({ length: k + 1 }, () => new Array<boolean>(capacity + 1).fill(false));
  const steps: DpStep[] = [];
  for (let i = 1; i <= k; i++) {
    const wi = weights[i - 1]!;
    const vi = values[i - 1]!;
    for (let w = 0; w <= capacity; w++) {
      const skip = T[i - 1]![w]!;
      if (wi > w) {
        T[i]![w] = skip;
        steps.push({ cell: [i, w], deps: [[i - 1, w]], value: skip, choice: 'skip', note: `Item ${i} (weight ${wi}) does not fit in ${w}: copy ${skip} from above` });
        continue;
      }
      const withIt = T[i - 1]![w - wi]! + vi;
      // Ties keep the item out (go up), matching the traceback rule.
      const t = withIt > skip;
      T[i]![w] = t ? withIt : skip;
      take[i]![w] = t;
      steps.push({
        cell: [i, w],
        deps: [[i - 1, w], [i - 1, w - wi]],
        value: T[i]![w]!,
        choice: t ? 'take' : 'skip',
        note: `Skip item ${i}: ${skip}; take it: ${T[i - 1]![w - wi]} + ${vi} = ${withIt}. ${t ? 'Take it' : 'Skip it'}`,
      });
    }
  }
  const path: Cell[] = [];
  const items: number[] = [];
  let w = capacity;
  for (let i = k; i > 0; i--) {
    path.push([i, w]);
    if (take[i]![w]) {
      items.unshift(i - 1);
      w -= weights[i - 1]!;
    }
  }
  path.push([0, w]);
  return {
    values: T,
    rowLabels: ['none', ...Array.from({ length: k }, (_, i) => `${weights[i]}/${values[i]}`)],
    colLabels: Array.from({ length: capacity + 1 }, (_, c) => String(c)),
    steps,
    path,
    answer: T[k]![capacity]!,
    lcs: '',
    items,
  };
}

export type ParsedItems = { ok: true; weights: number[]; values: number[] } | { ok: false; error: string };

/** Reads knapsack items written as "weight:value, weight:value". */
export function parseItems(text: string, maxItems: number, maxWeight: number, maxValue: number): ParsedItems {
  const parts = text
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length > maxItems) return { ok: false, error: `At most ${maxItems} items` };
  const weights: number[] = [];
  const values: number[] = [];
  for (const p of parts) {
    const m = /^(\d+)\s*[:/]\s*(\d+)$/.exec(p);
    if (!m) return { ok: false, error: `Write each item as weight:value, e.g. 3:4` };
    const wt = Number(m[1]);
    const v = Number(m[2]);
    if (wt < 1 || wt > maxWeight) return { ok: false, error: `Weights go from 1 to ${maxWeight}` };
    if (v < 1 || v > maxValue) return { ok: false, error: `Values go from 1 to ${maxValue}` };
    weights.push(wt);
    values.push(v);
  }
  return { ok: true, weights, values };
}

export function formatItems(weights: readonly number[], values: readonly number[]): string {
  return weights.map((w, i) => `${w}:${values[i]}`).join(', ');
}
