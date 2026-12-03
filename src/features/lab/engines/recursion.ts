/**
 * Recursive functions run for real, with every call, return and memo hit
 * recorded. The result is a call tree (with a tidy layout for drawing) plus
 * an event list; the call stack at any event is part of the event, so a
 * player can jump anywhere.
 */

export type RecursiveFn = 'factorial' | 'fibonacci' | 'power' | 'hanoi';

export type CallNode = {
  id: number;
  parent: number | null;
  /** e.g. "fib(4)". */
  label: string;
  /** Returned value, as text (powers of two up to 2^64 are exact this way). */
  value: string;
  /** Answered from the memo without recursing. */
  memo: boolean;
  /** Event index of the call and of the return. */
  callAt: number;
  returnAt: number;
  depth: number;
};

export type HanoiMove = { disk: number; from: string; to: string };

export type RecursionEvent = {
  kind: 'call' | 'return' | 'move';
  node: number;
  /** Ids on the stack after this event, bottom first. */
  stack: number[];
  /** Hanoi only: disks on pegs A, B and C after this event, bottom first. */
  pegs?: number[][];
  move?: HanoiMove;
  note: string;
};

export type RecursionTrace = {
  fn: RecursiveFn;
  n: number;
  nodes: CallNode[];
  events: RecursionEvent[];
  value: string;
  calls: number;
  memoHits: number;
  /** Most frames on the stack at once. */
  maxDepth: number;
  moves: HanoiMove[];
};

export const FUNCTION_LABELS: Record<RecursiveFn, string> = {
  factorial: 'Factorial',
  fibonacci: 'Fibonacci',
  power: 'Power',
  hanoi: 'Hanoi',
};

/** The function's definition, as shown beside the tree. */
export const DEFINITIONS: Record<RecursiveFn, string> = {
  factorial: 'fact(n) = 1 if n = 0, else n × fact(n − 1)',
  fibonacci: 'fib(n) = n if n < 2, else fib(n − 1) + fib(n − 2)',
  power: 'pow(n) = 1 if n = 0; pow(n/2)² if n is even; 2 × pow(n − 1) if odd',
  hanoi: 'hanoi(n, from, to): hanoi(n − 1, from, via); move n; hanoi(n − 1, via, to)',
};

export function runRecursion(fn: RecursiveFn, n: number, memoise = false): RecursionTrace {
  const nodes: CallNode[] = [];
  const events: RecursionEvent[] = [];
  const stack: number[] = [];
  const moves: HanoiMove[] = [];
  const pegs: Record<string, number[]> = { A: [], B: [], C: [] };
  if (fn === 'hanoi') for (let d = n; d >= 1; d--) pegs.A!.push(d);
  const pegSnapshot = () => (fn === 'hanoi' ? [pegs.A!.slice(), pegs.B!.slice(), pegs.C!.slice()] : undefined);
  let maxDepth = 0;
  let memoHits = 0;

  const emit = (kind: RecursionEvent['kind'], node: number, note: string, move?: HanoiMove) => {
    const p = pegSnapshot();
    events.push({ kind, node, stack: stack.slice(), note, ...(p ? { pegs: p } : {}), ...(move ? { move } : {}) });
  };
  const enter = (label: string): number => {
    const id = nodes.length;
    nodes.push({ id, parent: stack.length ? stack[stack.length - 1]! : null, label, value: '', memo: false, callAt: events.length, returnAt: -1, depth: stack.length });
    stack.push(id);
    maxDepth = Math.max(maxDepth, stack.length);
    emit('call', id, `Call ${label}: push a frame`);
    return id;
  };
  const leave = <T extends { toString(): string }>(id: number, value: T, how?: string): T => {
    const node = nodes[id]!;
    node.value = value.toString();
    node.returnAt = events.length;
    stack.pop();
    emit('return', id, `${node.label} returns ${node.value}${how ? ` (${how})` : ''}: pop its frame`);
    return value;
  };

  const fact = (k: number): number => {
    const id = enter(`fact(${k})`);
    if (k === 0) return leave(id, 1, 'base case');
    return leave(id, k * fact(k - 1), `${k} × fact(${k - 1})`);
  };

  const memo = new Map<number, number>();
  const fib = (k: number): number => {
    const id = enter(`fib(${k})`);
    if (memoise && memo.has(k)) {
      nodes[id]!.memo = true;
      memoHits++;
      return leave(id, memo.get(k)!, 'from the memo');
    }
    const v = k < 2 ? k : fib(k - 1) + fib(k - 2);
    if (memoise) memo.set(k, v);
    return leave(id, v, k < 2 ? 'base case' : `fib(${k - 1}) + fib(${k - 2})`);
  };

  const pow = (k: number): bigint => {
    const id = enter(`pow(${k})`);
    if (k === 0) return leave(id, 1n, 'base case');
    if (k % 2 === 0) {
      const half = pow(k / 2);
      return leave(id, half * half, `pow(${k / 2}) squared`);
    }
    return leave(id, 2n * pow(k - 1), `2 × pow(${k - 1})`);
  };

  const hanoi = (k: number, from: string, to: string, via: string): number => {
    const id = enter(`hanoi(${k}, ${from}→${to})`);
    const move = (disk: number) => {
      pegs[from]!.pop();
      pegs[to]!.push(disk);
      const m = { disk, from, to };
      moves.push(m);
      emit('move', id, `Move disk ${disk} from ${from} to ${to}`, m);
    };
    if (k === 1) {
      move(1);
      return leave(id, 1, 'one move');
    }
    const a = hanoi(k - 1, from, via, to);
    move(k);
    const b = hanoi(k - 1, via, to, from);
    return leave(id, a + 1 + b, 'moves made');
  };

  let value: string;
  switch (fn) {
    case 'factorial':
      value = String(fact(n));
      break;
    case 'fibonacci':
      value = String(fib(n));
      break;
    case 'power':
      value = pow(n).toString();
      break;
    case 'hanoi':
      value = String(hanoi(Math.max(1, n), 'A', 'C', 'B'));
      break;
  }
  return { fn, n, nodes, events, value, calls: nodes.length, memoHits, maxDepth, moves };
}

export type TreeLayout = { x: number[]; y: number[]; columns: number; levels: number };

/**
 * Tidy layout for an ordered tree: leaves take consecutive columns from left
 * to right and each parent sits midway over its first and last child.
 */
export function layoutCallTree(nodes: readonly CallNode[]): TreeLayout {
  const children = new Map<number, number[]>();
  let root: number | null = null;
  for (const nd of nodes) {
    if (nd.parent == null) root = nd.id;
    else children.set(nd.parent, [...(children.get(nd.parent) ?? []), nd.id]);
  }
  const x = new Array<number>(nodes.length).fill(0);
  const y = nodes.map((nd) => nd.depth);
  let col = 0;
  const place = (id: number) => {
    const kids = children.get(id) ?? [];
    if (!kids.length) x[id] = col++;
    else {
      kids.forEach(place);
      x[id] = (x[kids[0]!]! + x[kids[kids.length - 1]!]!) / 2;
    }
  };
  if (root != null) place(root);
  return { x, y, columns: col, levels: nodes.reduce((m, nd) => Math.max(m, nd.depth + 1), 0) };
}
