import type { ImageElement, InkStroke, TextElement } from '../types';

/**
 * One undoable change on one page. Every editing action is expressed as
 * "these strokes left, these strokes arrived" (an update keeps ids), or as a
 * text element (or image) changing from `before` to `after`.
 */
export type HistoryOp =
  | { kind: 'ink'; pageKey: string; removed: InkStroke[]; added: InkStroke[] }
  | { kind: 'text'; pageKey: string; before: TextElement | null; after: TextElement | null }
  | { kind: 'image'; pageKey: string; before: ImageElement | null; after: ImageElement | null }
  | { kind: 'batch'; ops: HistoryOp[] };

export function invert(op: HistoryOp): HistoryOp {
  if (op.kind === 'ink') return { ...op, removed: op.added, added: op.removed };
  if (op.kind === 'text' || op.kind === 'image') return { ...op, before: op.after, after: op.before } as HistoryOp;
  return { kind: 'batch', ops: op.ops.slice().reverse().map(invert) };
}

/** Flattens batches into page-level ops in application order. */
export function flatten(op: HistoryOp): Exclude<HistoryOp, { kind: 'batch' }>[] {
  return op.kind === 'batch' ? op.ops.flatMap(flatten) : [op];
}

function isEmpty(op: HistoryOp): boolean {
  if (op.kind === 'ink') return !op.added.length && !op.removed.length;
  if (op.kind === 'text' || op.kind === 'image') return op.before === null && op.after === null;
  return op.ops.every(isEmpty);
}

/** Applies an ink op to a stroke list (pure). Updated strokes keep their order. */
export function applyInk(strokes: readonly InkStroke[], removed: readonly InkStroke[], added: readonly InkStroke[]): InkStroke[] {
  const removedIds = new Set(removed.map((s) => s.id));
  const addedById = new Map(added.map((s) => [s.id, s]));
  const out: InkStroke[] = [];
  for (const s of strokes) {
    const replacement = addedById.get(s.id);
    if (replacement) {
      out.push(replacement);
      addedById.delete(s.id);
    } else if (!removedIds.has(s.id)) {
      out.push(s);
    }
  }
  for (const s of addedById.values()) out.push(s);
  return out.sort((a, b) => a.z - b.z || a.createdAt - b.createdAt);
}

export function applyText(texts: readonly TextElement[], before: TextElement | null, after: TextElement | null): TextElement[] {
  const id = (after ?? before)?.id;
  const rest = texts.filter((t) => t.id !== id);
  return after ? [...rest, after].sort((a, b) => a.z - b.z) : rest;
}

/** Same as applyText for images: replace by id, keep z order. */
export function applyImage(images: readonly ImageElement[], before: ImageElement | null, after: ImageElement | null): ImageElement[] {
  const id = (after ?? before)?.id;
  const rest = images.filter((i) => i.id !== id);
  return after ? [...rest, after].sort((a, b) => a.z - b.z) : rest;
}

const LIMIT = 200;

export class History {
  private undoStack: HistoryOp[] = [];
  private redoStack: HistoryOp[] = [];

  push(op: HistoryOp) {
    if (isEmpty(op)) return;
    this.undoStack.push(op);
    if (this.undoStack.length > LIMIT) this.undoStack.shift();
    this.redoStack = [];
  }
  /** Returns the op to apply for undo (already inverted), or null. */
  undo(): HistoryOp | null {
    const op = this.undoStack.pop();
    if (!op) return null;
    this.redoStack.push(op);
    return invert(op);
  }
  redo(): HistoryOp | null {
    const op = this.redoStack.pop();
    if (!op) return null;
    this.undoStack.push(op);
    return op;
  }
  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }
}
