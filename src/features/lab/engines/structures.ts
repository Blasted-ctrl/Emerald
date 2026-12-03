/**
 * Stack, queue, singly linked list and binary search tree, each operation
 * recorded as a list of frames (a snapshot plus the elements being looked
 * at). Snapshots are immutable, so a player can jump to any frame.
 */

export type StructureKind = 'stack' | 'queue' | 'linked-list' | 'bst';
export type StructureOp = 'push' | 'pop' | 'enqueue' | 'dequeue' | 'insert' | 'delete' | 'search';

export type Operation = { op: StructureOp; value?: number };

export const OPS_BY_KIND: Record<StructureKind, StructureOp[]> = {
  stack: ['push', 'pop'],
  queue: ['enqueue', 'dequeue'],
  'linked-list': ['insert', 'delete', 'search'],
  bst: ['insert', 'delete', 'search'],
};

export const STRUCTURE_LABELS: Record<StructureKind, string> = {
  stack: 'Stack',
  queue: 'Queue',
  'linked-list': 'Linked list',
  bst: 'Binary search tree',
};

/** A node of a list-like structure; ids stay stable across frames for highlighting. */
export type Cell = { id: number; value: number };

export type BstNode = { id: number; value: number; left: number | null; right: number | null };
export type Bst = { root: number | null; nodes: Readonly<Record<number, BstNode>> };

export type StructureSnapshot = { kind: 'list'; cells: readonly Cell[] } | { kind: 'tree'; tree: Bst };

export type Frame = {
  snapshot: StructureSnapshot;
  /** Ids of cells or nodes being visited. */
  highlight: number[];
  /** Ids found or just added, drawn with the accent. */
  result: number[];
  note: string;
  /** Index of the operation this frame belongs to. */
  opIndex: number;
};

export const MAX_OPERATIONS = 40;

function needsValue(op: StructureOp): boolean {
  return op === 'push' || op === 'enqueue' || op === 'insert' || op === 'delete' || op === 'search';
}

export function describeOperation(o: Operation): string {
  return needsValue(o.op) ? `${o.op} ${o.value}` : o.op;
}

// ---- List-like structures ----------------------------------------------------------------

function runList(kind: 'stack' | 'queue' | 'linked-list', ops: readonly Operation[]): Frame[] {
  let cells: Cell[] = [];
  let nextId = 1;
  const frames: Frame[] = [];
  const push = (opIndex: number, note: string, highlight: number[] = [], result: number[] = []) =>
    frames.push({ snapshot: { kind: 'list', cells }, highlight, result, note, opIndex });

  push(-1, 'Empty');
  ops.forEach((o, opIndex) => {
    const v = o.value ?? 0;
    switch (o.op) {
      case 'push':
      case 'enqueue': {
        const id = nextId++;
        cells = [...cells, { id, value: v }];
        push(opIndex, o.op === 'push' ? `Push ${v} on top` : `Enqueue ${v} at the back`, [], [id]);
        break;
      }
      case 'pop': {
        const top = cells[cells.length - 1];
        if (!top) {
          push(opIndex, 'Pop on an empty stack: underflow');
          break;
        }
        push(opIndex, `Top is ${top.value}`, [top.id]);
        cells = cells.slice(0, -1);
        push(opIndex, `Popped ${top.value}`);
        break;
      }
      case 'dequeue': {
        const front = cells[0];
        if (!front) {
          push(opIndex, 'Dequeue on an empty queue: underflow');
          break;
        }
        push(opIndex, `Front is ${front.value}`, [front.id]);
        cells = cells.slice(1);
        push(opIndex, `Dequeued ${front.value}`);
        break;
      }
      case 'insert': {
        // Append at the tail: a singly linked list without a tail pointer walks there.
        for (const c of cells) push(opIndex, `Walk to the tail: at ${c.value}`, [c.id]);
        const id = nextId++;
        cells = [...cells, { id, value: v }];
        push(opIndex, `Link ${v} after the tail`, [], [id]);
        break;
      }
      case 'search':
      case 'delete': {
        let found: Cell | null = null;
        for (const c of cells) {
          push(opIndex, `Compare ${c.value} with ${v}`, [c.id]);
          if (c.value === v) {
            found = c;
            break;
          }
        }
        if (!found) {
          push(opIndex, `${v} is not in the list`);
          break;
        }
        if (o.op === 'search') {
          push(opIndex, `Found ${v}`, [], [found.id]);
        } else {
          const f = found;
          cells = cells.filter((c) => c.id !== f.id);
          push(opIndex, `Unlink ${v}: its predecessor now points past it`);
        }
        break;
      }
      default:
        push(opIndex, `${o.op} is not a ${kind} operation`);
    }
  });
  return frames;
}

// ---- Binary search tree ----------------------------------------------------------------

function withNode(t: Bst, node: BstNode): Bst {
  return { root: t.root, nodes: { ...t.nodes, [node.id]: node } };
}

function without(t: Bst, id: number): Bst {
  const nodes = { ...t.nodes };
  delete nodes[id];
  return { root: t.root, nodes };
}

/** Replaces the link that points to `childId` (from `parentId`, or the root) with `next`. */
function relink(t: Bst, parentId: number | null, childId: number, next: number | null): Bst {
  if (parentId == null) return { root: next, nodes: t.nodes };
  const p = t.nodes[parentId]!;
  return withNode(t, p.left === childId ? { ...p, left: next } : { ...p, right: next });
}

function runBst(ops: readonly Operation[]): Frame[] {
  let tree: Bst = { root: null, nodes: {} };
  let nextId = 1;
  const frames: Frame[] = [];
  const push = (opIndex: number, note: string, highlight: number[] = [], result: number[] = []) =>
    frames.push({ snapshot: { kind: 'tree', tree }, highlight, result, note, opIndex });

  push(-1, 'Empty tree');
  ops.forEach((o, opIndex) => {
    const v = o.value ?? 0;
    if (o.op !== 'insert' && o.op !== 'delete' && o.op !== 'search') {
      push(opIndex, `${o.op} is not a tree operation`);
      return;
    }
    // Walk down from the root.
    let parent: number | null = null;
    let cur = tree.root;
    const path: number[] = [];
    while (cur != null) {
      const n: BstNode = tree.nodes[cur]!;
      path.push(cur);
      if (v === n.value) {
        push(opIndex, `${v} equals ${n.value}`, [...path]);
        break;
      }
      const goLeft = v < n.value;
      push(opIndex, `${v} ${goLeft ? '<' : '>'} ${n.value}: go ${goLeft ? 'left' : 'right'}`, [...path]);
      parent = cur;
      cur = goLeft ? n.left : n.right;
    }

    if (o.op === 'search') {
      if (cur != null) push(opIndex, `Found ${v} at depth ${path.length - 1}`, path.slice(0, -1), [cur]);
      else push(opIndex, `${v} is not in the tree`, path);
      return;
    }

    if (o.op === 'insert') {
      if (cur != null) {
        push(opIndex, `${v} is already in the tree; no duplicates`, [], [cur]);
        return;
      }
      const id = nextId++;
      tree = withNode(tree, { id, value: v, left: null, right: null });
      if (parent == null) tree = { root: id, nodes: tree.nodes };
      else {
        const p = tree.nodes[parent]!;
        tree = withNode(tree, v < p.value ? { ...p, left: id } : { ...p, right: id });
      }
      push(opIndex, parent == null ? `${v} becomes the root` : `Attach ${v} as a leaf`, [], [id]);
      return;
    }

    // Delete.
    if (cur == null) {
      push(opIndex, `${v} is not in the tree`, path);
      return;
    }
    const target: BstNode = tree.nodes[cur]!;
    if (target.left == null || target.right == null) {
      const child: number | null = target.left ?? target.right;
      tree = without(relink(tree, parent, target.id, child), target.id);
      push(opIndex, child == null ? `Remove leaf ${v}` : `Replace ${v} with its only child`, [], child != null ? [child] : []);
      return;
    }
    // Two children: copy the in-order successor (leftmost of the right subtree), then remove it.
    let succParent = target.id;
    let succ = target.right;
    const succPath = [target.id];
    while (tree.nodes[succ]!.left != null) {
      succPath.push(succ);
      push(opIndex, `Find the successor: at ${tree.nodes[succ]!.value}, go left`, [...succPath]);
      succParent = succ;
      succ = tree.nodes[succ]!.left!;
    }
    const s: BstNode = tree.nodes[succ]!;
    push(opIndex, `Successor is ${s.value}`, [target.id, succ]);
    tree = withNode(tree, { ...tree.nodes[target.id]!, value: s.value });
    tree = without(relink(tree, succParent, succ, s.right), succ);
    push(opIndex, `Copy ${s.value} into the deleted node and remove the successor`, [], [target.id]);
  });
  return frames;
}

export function runStructure(kind: StructureKind, ops: readonly Operation[]): Frame[] {
  if (ops.length > MAX_OPERATIONS) throw new Error(`At most ${MAX_OPERATIONS} operations`);
  return kind === 'bst' ? runBst(ops) : runList(kind, ops);
}

/** Values of a snapshot in reading order (top of stack last; tree in order). */
export function snapshotValues(s: StructureSnapshot): number[] {
  if (s.kind === 'list') return s.cells.map((c) => c.value);
  const out: number[] = [];
  const walk = (id: number | null) => {
    if (id == null) return;
    const n = s.tree.nodes[id]!;
    walk(n.left);
    out.push(n.value);
    walk(n.right);
  };
  walk(s.tree.root);
  return out;
}

export function treeHeight(t: Bst): number {
  const h = (id: number | null): number => (id == null ? 0 : 1 + Math.max(h(t.nodes[id]!.left), h(t.nodes[id]!.right)));
  return h(t.root);
}

export type TreeLayout = {
  nodes: { id: number; value: number; x: number; y: number }[];
  edges: { from: number; to: number }[];
  /** Columns (in-order positions) and levels used, for scaling. */
  columns: number;
  levels: number;
};

/** In-order position as x and depth as y: never overlaps, easy to read. */
export function layoutTree(t: Bst): TreeLayout {
  const nodes: TreeLayout['nodes'] = [];
  const edges: TreeLayout['edges'] = [];
  let col = 0;
  let levels = 0;
  const walk = (id: number | null, depth: number) => {
    if (id == null) return;
    const n = t.nodes[id]!;
    walk(n.left, depth + 1);
    nodes.push({ id, value: n.value, x: col++, y: depth });
    levels = Math.max(levels, depth + 1);
    if (n.left != null) edges.push({ from: id, to: n.left });
    if (n.right != null) edges.push({ from: id, to: n.right });
    walk(n.right, depth + 1);
  };
  walk(t.root, 0);
  return { nodes, edges, columns: col, levels };
}
