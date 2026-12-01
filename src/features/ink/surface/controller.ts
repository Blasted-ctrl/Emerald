import type { SkPicture } from '@shopify/react-native-skia';

import { db } from '@/database/client';
import { inkRepo, type InkTarget } from '@/database/repositories/ink';
import { showError } from '@/stores/overlayStore';
import { createId } from '@/utils/id';

import { computeBBox, eraseFromStroke, pointInPolygon, strokeHitsCircle, strokeInLasso, transformPoints, unionBBox } from '../geometry';
import { recordStrokes } from '../skia';
import type { BBox, InkStroke, StrokeStyle, TextElement } from '../types';
import { applyInk, applyText, flatten, History, type HistoryOp } from './history';

export type SurfacePage = {
  key: string;
  width: number;
  height: number;
  target: InkTarget;
};

export type PageState = {
  strokes: InkStroke[];
  texts: TextElement[];
  /** Strokes not in the current selection. */
  picture: SkPicture | null;
  /** Strokes in the current selection (drawn with the live selection transform). */
  selectedPicture: SkPicture | null;
  loaded: boolean;
};

export type Selection = {
  pageKey: string;
  pageIndex: number;
  strokeIds: Set<string>;
  textIds: Set<string>;
  bbox: BBox;
};

type EraseBatch = { pageKey: string; removed: Map<string, InkStroke>; added: Map<string, InkStroke> };

/** Approximate height of a text box, for hit-testing and selection. */
export function textHeight(t: TextElement): number {
  const lines = Math.max(1, Math.ceil((t.text.length * t.fontSize * 0.52) / Math.max(40, t.width)) + (t.text.match(/\n/g)?.length ?? 0));
  return lines * t.fontSize * 1.3;
}

function textBBox(t: TextElement): BBox {
  return { minX: t.x, minY: t.y, maxX: t.x + t.width, maxY: t.y + textHeight(t) };
}

/**
 * Owns ink state for a set of pages: loading, editing, pictures, undo/redo
 * and persistence. Rendering and gestures live in the surface component.
 * Every change is saved immediately, so there is no "save" step to forget.
 */
export class InkController {
  pages: SurfacePage[] = [];
  readonly states = new Map<string, PageState>();
  readonly history = new History();
  selection: Selection | null = null;
  private erase: EraseBatch | null = null;
  private loading = new Map<string, Promise<void>>();
  private listeners = new Set<() => void>();
  private version = 0;

  /** Arrow function: passed unbound to useSyncExternalStore. */
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach((l) => l());
  }

  setPages(pages: SurfacePage[]) {
    this.pages = pages;
    const keys = new Set(pages.map((p) => p.key));
    for (const k of [...this.states.keys()]) if (!keys.has(k)) this.states.delete(k);
    if (this.selection && !keys.has(this.selection.pageKey)) this.selection = null;
    this.emit();
  }

  state(key: string): PageState | undefined {
    return this.states.get(key);
  }

  private page(key: string): SurfacePage | undefined {
    return this.pages.find((p) => p.key === key);
  }

  ensureLoaded(index: number): Promise<void> {
    const page = this.pages[index];
    if (!page) return Promise.resolve();
    if (this.states.get(page.key)?.loaded) return Promise.resolve();
    const pending = this.loading.get(page.key);
    if (pending) return pending;
    const p = inkRepo
      .load(db(), page.target)
      .then((ink) => {
        const st: PageState = { strokes: ink.strokes, texts: ink.texts, picture: null, selectedPicture: null, loaded: true };
        this.states.set(page.key, st);
        this.rebuild(page.key, false);
        this.emit();
      })
      .catch((e) => showError(e, 'Could not load this page'))
      .finally(() => this.loading.delete(page.key));
    this.loading.set(page.key, p);
    return p;
  }

  /** Re-records the page's pictures, splitting out the selection. */
  private rebuild(key: string, emit = true) {
    const st = this.states.get(key);
    const page = this.page(key);
    if (!st || !page) return;
    const sel = this.selection?.pageKey === key ? this.selection.strokeIds : null;
    const base = sel ? st.strokes.filter((s) => !sel.has(s.id)) : st.strokes;
    st.picture = recordStrokes(base, page.width, page.height);
    st.selectedPicture = sel ? recordStrokes(st.strokes.filter((s) => sel.has(s.id)), page.width, page.height) : null;
    if (emit) this.emit();
  }

  private nextZ(st: PageState): number {
    let z = 0;
    for (const s of st.strokes) z = Math.max(z, s.z);
    for (const t of st.texts) z = Math.max(z, t.z);
    return z + 1;
  }

  private persist(op: HistoryOp) {
    const run = async () => {
      for (const o of flatten(op)) {
        const page = this.page(o.pageKey);
        if (!page) continue;
        if (o.kind === 'ink') {
          await inkRepo.removeStrokes(db(), page.target, o.removed.filter((r) => !o.added.some((a) => a.id === r.id)).map((s) => s.id));
          await inkRepo.addStrokes(db(), page.target, o.added);
        } else if (o.after) {
          await inkRepo.upsertText(db(), page.target, o.after);
        } else if (o.before) {
          await inkRepo.removeText(db(), page.target, o.before.id);
        }
      }
    };
    run().catch((e) => showError(e, 'Could not save the last change'));
  }

  /** Applies an op to in-memory state, persists it, and optionally records it for undo. */
  private apply(op: HistoryOp, record: boolean) {
    const touched = new Set<string>();
    for (const o of flatten(op)) {
      const st = this.states.get(o.pageKey);
      if (!st) continue;
      if (o.kind === 'ink') st.strokes = applyInk(st.strokes, o.removed, o.added);
      else st.texts = applyText(st.texts, o.before, o.after);
      touched.add(o.pageKey);
    }
    this.persist(op);
    if (record) this.history.push(op);
    for (const k of touched) this.rebuild(k, false);
    this.emit();
  }

  // ---- Ink -----------------------------------------------------------------

  addStroke(index: number, points: number[], style: StrokeStyle): InkStroke | null {
    const page = this.pages[index];
    const st = page && this.states.get(page.key);
    if (!page || !st || points.length < 3) return null;
    const stroke: InkStroke = {
      id: createId(),
      ...style,
      points,
      bbox: computeBBox(points),
      z: this.nextZ(st),
      createdAt: Date.now(),
    };
    this.clearSelection(false);
    this.apply({ kind: 'ink', pageKey: page.key, removed: [], added: [stroke] }, true);
    return stroke;
  }

  /**
   * Erases along the segment from (x0, y0) to (x1, y1), sampling every half
   * radius so a fast eraser motion cannot skip over ink between samples.
   */
  eraseAlong(index: number, x0: number, y0: number, x1: number, y1: number, radius: number, partial: boolean) {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / Math.max(1, radius / 2)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      this.eraseAt(index, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, radius, partial);
    }
  }

  /** Stroke or partial erase at a point. Changes are batched until eraseEnd(). */
  eraseAt(index: number, x: number, y: number, radius: number, partial: boolean) {
    const page = this.pages[index];
    const st = page && this.states.get(page.key);
    if (!page || !st) return;
    if (!this.erase || this.erase.pageKey !== page.key) {
      this.eraseEnd();
      this.erase = { pageKey: page.key, removed: new Map(), added: new Map() };
    }
    const batch = this.erase;
    let changed = false;
    const next: InkStroke[] = [];
    for (const s of st.strokes) {
      if (!partial) {
        if (strokeHitsCircle(s, x, y, radius)) {
          changed = true;
          if (batch.added.has(s.id)) batch.added.delete(s.id);
          else batch.removed.set(s.id, s);
          continue;
        }
        next.push(s);
        continue;
      }
      const pieces = eraseFromStroke(s, x, y, radius);
      if (!pieces) {
        next.push(s);
        continue;
      }
      changed = true;
      if (batch.added.has(s.id)) batch.added.delete(s.id);
      else batch.removed.set(s.id, s);
      for (const pts of pieces) {
        const piece: InkStroke = { ...s, id: createId(), points: pts, bbox: computeBBox(pts) };
        batch.added.set(piece.id, piece);
        next.push(piece);
      }
    }
    if (!changed) return;
    st.strokes = next;
    this.rebuild(page.key);
  }

  eraseEnd() {
    const batch = this.erase;
    this.erase = null;
    if (!batch || (!batch.removed.size && !batch.added.size)) return;
    const op: HistoryOp = { kind: 'ink', pageKey: batch.pageKey, removed: [...batch.removed.values()], added: [...batch.added.values()] };
    // State already reflects the erase; persist and record without re-applying.
    this.persist(op);
    this.history.push(op);
    this.emit();
  }

  // ---- Selection -----------------------------------------------------------

  selectLasso(index: number, polygon: number[]) {
    const page = this.pages[index];
    const st = page && this.states.get(page.key);
    if (!page || !st) return;
    const strokeIds = new Set(st.strokes.filter((s) => strokeInLasso(s, polygon)).map((s) => s.id));
    const textIds = new Set(
      st.texts
        .filter((t) => {
          const b = textBBox(t);
          return pointInPolygon((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, polygon);
        })
        .map((t) => t.id),
    );
    this.setSelection(page.key, index, strokeIds, textIds);
  }

  private setSelection(pageKey: string, pageIndex: number, strokeIds: Set<string>, textIds: Set<string>) {
    const st = this.states.get(pageKey);
    const previous = this.selection?.pageKey;
    if (!st || (!strokeIds.size && !textIds.size)) {
      this.selection = null;
      if (previous) this.rebuild(previous, false);
      this.emit();
      return;
    }
    const boxes = [
      ...st.strokes.filter((s) => strokeIds.has(s.id)).map((s) => ({
        minX: s.bbox.minX - s.width / 2,
        minY: s.bbox.minY - s.width / 2,
        maxX: s.bbox.maxX + s.width / 2,
        maxY: s.bbox.maxY + s.width / 2,
      })),
      ...st.texts.filter((t) => textIds.has(t.id)).map(textBBox),
    ];
    this.selection = { pageKey, pageIndex, strokeIds, textIds, bbox: unionBBox(boxes)! };
    if (previous && previous !== pageKey) this.rebuild(previous, false);
    this.rebuild(pageKey, false);
    this.emit();
  }

  clearSelection(emit = true) {
    if (!this.selection) return;
    const key = this.selection.pageKey;
    this.selection = null;
    this.rebuild(key, false);
    if (emit) this.emit();
  }

  /** Moves/scales the selection about its top-left corner. */
  transformSelection(dx: number, dy: number, scale: number) {
    const sel = this.selection;
    const st = sel && this.states.get(sel.pageKey);
    if (!sel || !st || (dx === 0 && dy === 0 && scale === 1)) return;
    const t = { dx, dy, scale, originX: sel.bbox.minX, originY: sel.bbox.minY };
    const before = st.strokes.filter((s) => sel.strokeIds.has(s.id));
    const after = before.map((s) => {
      const points = transformPoints(s.points, t);
      return { ...s, points, width: s.width * scale, bbox: computeBBox(points) };
    });
    const textOps: HistoryOp[] = st.texts
      .filter((x) => sel.textIds.has(x.id))
      .map((x) => ({
        kind: 'text' as const,
        pageKey: sel.pageKey,
        before: x,
        after: {
          ...x,
          x: t.originX + (x.x - t.originX) * scale + dx,
          y: t.originY + (x.y - t.originY) * scale + dy,
          width: x.width * scale,
          fontSize: Math.max(8, x.fontSize * scale),
        },
      }));
    this.apply({ kind: 'batch', ops: [{ kind: 'ink', pageKey: sel.pageKey, removed: before, added: after }, ...textOps] }, true);
    this.setSelection(sel.pageKey, sel.pageIndex, sel.strokeIds, sel.textIds);
  }

  deleteSelection() {
    const sel = this.selection;
    const st = sel && this.states.get(sel.pageKey);
    if (!sel || !st) return;
    const removed = st.strokes.filter((s) => sel.strokeIds.has(s.id));
    const textOps: HistoryOp[] = st.texts
      .filter((x) => sel.textIds.has(x.id))
      .map((x) => ({ kind: 'text' as const, pageKey: sel.pageKey, before: x, after: null }));
    this.selection = null;
    this.apply({ kind: 'batch', ops: [{ kind: 'ink', pageKey: sel.pageKey, removed, added: [] }, ...textOps] }, true);
  }

  /** Recolours the selected strokes (and text). */
  recolorSelection(color: string) {
    const sel = this.selection;
    const st = sel && this.states.get(sel.pageKey);
    if (!sel || !st) return;
    const before = st.strokes.filter((s) => sel.strokeIds.has(s.id) && s.tool !== 'highlighter');
    const after = before.map((s) => ({ ...s, color }));
    const textOps: HistoryOp[] = st.texts
      .filter((x) => sel.textIds.has(x.id))
      .map((x) => ({ kind: 'text' as const, pageKey: sel.pageKey, before: x, after: { ...x, color } }));
    this.apply({ kind: 'batch', ops: [{ kind: 'ink', pageKey: sel.pageKey, removed: before, added: after }, ...textOps] }, true);
  }

  // ---- Text ----------------------------------------------------------------

  textAt(index: number, x: number, y: number): TextElement | null {
    const page = this.pages[index];
    const st = page && this.states.get(page.key);
    if (!st) return null;
    for (let i = st.texts.length - 1; i >= 0; i--) {
      const b = textBBox(st.texts[i]!);
      if (x >= b.minX - 6 && x <= b.maxX + 6 && y >= b.minY - 6 && y <= b.maxY + 6) return st.texts[i]!;
    }
    return null;
  }

  newText(index: number, x: number, y: number, style: { color: string; fontSize: number }): TextElement | null {
    const page = this.pages[index];
    const st = page && this.states.get(page.key);
    if (!page || !st) return null;
    const width = Math.min(420, page.width - x - 20);
    return {
      id: createId(),
      kind: 'text',
      x: Math.max(4, Math.min(x, page.width - 80)),
      y: Math.max(4, y - style.fontSize * 0.6),
      width: Math.max(80, width),
      text: '',
      fontSize: style.fontSize,
      color: style.color,
      z: this.nextZ(st),
    };
  }

  /** Saves edited text; empty text deletes the element. */
  commitText(index: number, original: TextElement | null, edited: TextElement) {
    const page = this.pages[index];
    if (!page) return;
    const empty = !edited.text.trim();
    if (empty && !original) return;
    if (original && !empty && original.text === edited.text && original.x === edited.x && original.y === edited.y) return;
    this.apply({ kind: 'text', pageKey: page.key, before: original, after: empty ? null : { ...edited, text: edited.text.replace(/\s+$/, '') } }, true);
  }

  // ---- History -------------------------------------------------------------

  undo() {
    this.eraseEnd();
    const op = this.history.undo();
    if (!op) return;
    this.clearSelection(false);
    this.apply(op, false);
  }

  redo() {
    this.eraseEnd();
    const op = this.history.redo();
    if (!op) return;
    this.clearSelection(false);
    this.apply(op, false);
  }

  /** All loaded strokes and texts per page, for export. */
  async loadAll(): Promise<void> {
    await Promise.all(this.pages.map((_, i) => this.ensureLoaded(i)));
  }
}
