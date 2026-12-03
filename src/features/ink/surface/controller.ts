import type { SkPicture } from '@shopify/react-native-skia';

import { db } from '@/database/client';
import { inkRepo, type InkTarget } from '@/database/repositories/ink';
import { showError } from '@/stores/overlayStore';
import { createId } from '@/utils/id';

import {
  boxBBox,
  boxContains,
  computeBBox,
  eraseFromStroke,
  normalizeAngle,
  pointInPolygon,
  rotatePoint,
  rotatePoints,
  strokeHitsCircle,
  strokeInLasso,
  transformPoints,
  unionBBox,
} from '../geometry';
import { recordStrokes } from '../skia';
import type { BBox, ImageElement, InkStroke, StrokeStyle, TextElement } from '../types';
import { applyImage, applyInk, applyText, flatten, History, type HistoryOp } from './history';

export type SurfacePage = {
  key: string;
  width: number;
  height: number;
  target: InkTarget;
};

export type PageState = {
  strokes: InkStroke[];
  texts: TextElement[];
  images: ImageElement[];
  /** Images and strokes not in the current selection. */
  picture: SkPicture | null;
  /** Images and strokes in the current selection (drawn with the live selection transform). */
  selectedPicture: SkPicture | null;
  loaded: boolean;
};

export type Selection = {
  pageKey: string;
  pageIndex: number;
  strokeIds: Set<string>;
  textIds: Set<string>;
  imageIds: Set<string>;
  bbox: BBox;
};

type EraseBatch = { pageKey: string; removed: Map<string, InkStroke>; added: Map<string, InkStroke> };

/** How far a duplicate lands from the original, in page units. */
export const DUPLICATE_OFFSET = 28;

/** Approximate height of a text box, for hit-testing and selection. */
export function textHeight(t: TextElement): number {
  const lines = Math.max(1, Math.ceil((t.text.length * t.fontSize * 0.52) / Math.max(40, t.width)) + (t.text.match(/\n/g)?.length ?? 0));
  return lines * t.fontSize * 1.3;
}

function textBBox(t: TextElement): BBox {
  return { minX: t.x, minY: t.y, maxX: t.x + t.width, maxY: t.y + textHeight(t) };
}

/** Stroke bounds including its width. */
function inkBBox(s: InkStroke): BBox {
  return { minX: s.bbox.minX - s.width / 2, minY: s.bbox.minY - s.width / 2, maxX: s.bbox.maxX + s.width / 2, maxY: s.bbox.maxY + s.width / 2 };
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
    if (this.selection) {
      const index = pages.findIndex((p) => p.key === this.selection!.pageKey);
      if (index !== this.selection.pageIndex) this.selection = { ...this.selection, pageIndex: index };
    }
    this.emit();
  }

  state(key: string): PageState | undefined {
    return this.states.get(key);
  }

  indexOf(key: string): number {
    return this.pages.findIndex((p) => p.key === key);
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
        const st: PageState = {
          strokes: ink.strokes,
          texts: ink.texts,
          images: ink.images,
          picture: null,
          selectedPicture: null,
          loaded: true,
        };
        this.states.set(page.key, st);
        this.rebuild(page.key, false);
        this.emit();
      })
      .catch((e) => showError(e, 'Could not load this page'))
      .finally(() => this.loading.delete(page.key));
    this.loading.set(page.key, p);
    return p;
  }

  /** An image file finished decoding: redraw the loaded pages that show it. */
  imageReady(file: string) {
    let changed = false;
    for (const [key, st] of this.states) {
      if (st.images.some((i) => i.file === file)) {
        this.rebuild(key, false);
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  /** Re-records the page's pictures, splitting out the selection. */
  private rebuild(key: string, emit = true) {
    const st = this.states.get(key);
    const page = this.page(key);
    if (!st || !page) return;
    const sel = this.selection?.pageKey === key ? this.selection : null;
    const strokes = sel ? st.strokes.filter((s) => !sel.strokeIds.has(s.id)) : st.strokes;
    const images = sel ? st.images.filter((i) => !sel.imageIds.has(i.id)) : st.images;
    st.picture = recordStrokes(strokes, page.width, page.height, images);
    st.selectedPicture = sel
      ? recordStrokes(
          st.strokes.filter((s) => sel.strokeIds.has(s.id)),
          page.width,
          page.height,
          st.images.filter((i) => sel.imageIds.has(i.id)),
        )
      : null;
    if (emit) this.emit();
  }

  private nextZ(st: PageState): number {
    let z = 0;
    for (const s of st.strokes) z = Math.max(z, s.z);
    for (const t of st.texts) z = Math.max(z, t.z);
    for (const i of st.images) z = Math.max(z, i.z);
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
        } else if (o.kind === 'image') {
          if (o.after) await inkRepo.upsertImage(db(), page.target, o.after);
          else if (o.before) await inkRepo.removeImage(db(), page.target, o.before.id);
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
      else if (o.kind === 'image') st.images = applyImage(st.images, o.before, o.after);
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

  /** Removes whole strokes in one undoable step (scribble to erase). */
  removeStrokes(index: number, ids: ReadonlySet<string>): number {
    const page = this.pages[index];
    const st = page && this.states.get(page.key);
    if (!page || !st || !ids.size) return 0;
    const removed = st.strokes.filter((s) => ids.has(s.id));
    if (!removed.length) return 0;
    this.clearSelection(false);
    this.apply({ kind: 'ink', pageKey: page.key, removed, added: [] }, true);
    return removed.length;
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

  /** Colour of the topmost stroke or text under (x, y), for the eyedropper. */
  colorAt(index: number, x: number, y: number, radius = 6): { color: string; tool: InkStroke['tool'] | 'text' } | null {
    const page = this.pages[index];
    const st = page && this.states.get(page.key);
    if (!st) return null;
    let best: { z: number; color: string; tool: InkStroke['tool'] | 'text' } | null = null;
    for (const s of st.strokes) {
      if ((!best || s.z > best.z) && strokeHitsCircle(s, x, y, radius)) best = { z: s.z, color: s.color, tool: s.tool };
    }
    for (const t of st.texts) {
      const b = textBBox(t);
      if ((!best || t.z > best.z) && x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY) best = { z: t.z, color: t.color, tool: 'text' };
    }
    return best ? { color: best.color, tool: best.tool } : null;
  }

  // ---- Images --------------------------------------------------------------

  /**
   * Places an image centred on (cx, cy), scaled to fit `maxWidth` (and the
   * page), selects it and returns it. Notebook pages only.
   */
  addImage(index: number, file: string, naturalWidth: number, naturalHeight: number, cx: number, cy: number, maxWidth = 600): ImageElement | null {
    const page = this.pages[index];
    const st = page && this.states.get(page.key);
    if (!page || !st || page.target.kind !== 'notebook' || naturalWidth <= 0 || naturalHeight <= 0) return null;
    const k = Math.min(maxWidth / naturalWidth, (page.height * 0.8) / naturalHeight, (page.width * 0.9) / naturalWidth, 1e6);
    const width = Math.max(20, naturalWidth * k);
    const height = Math.max(20, naturalHeight * k);
    const x = Math.max(0, Math.min(page.width - width, cx - width / 2));
    const y = Math.max(0, Math.min(page.height - height, cy - height / 2));
    const img: ImageElement = { id: createId(), kind: 'image', file, x, y, width, height, rotation: 0, z: this.nextZ(st) };
    this.clearSelection(false);
    this.apply({ kind: 'image', pageKey: page.key, before: null, after: img }, true);
    this.setSelection(page.key, index, new Set(), new Set(), new Set([img.id]));
    return img;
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
    const imageIds = new Set(
      st.images.filter((i) => pointInPolygon(i.x + i.width / 2, i.y + i.height / 2, polygon)).map((i) => i.id),
    );
    this.setSelection(page.key, index, strokeIds, textIds, imageIds);
  }

  /**
   * Selects the topmost item under a tap (image, text or stroke). Returns
   * false when nothing is there, so the caller can clear the selection.
   */
  selectAt(index: number, x: number, y: number): boolean {
    const page = this.pages[index];
    const st = page && this.states.get(page.key);
    if (!page || !st) return false;
    type Hit = { z: number; kind: 'stroke' | 'text' | 'image'; id: string };
    let best: Hit | null = null;
    const consider = (h: Hit) => {
      if (!best || h.z > best.z) best = h;
    };
    for (const s of st.strokes) if (strokeHitsCircle(s, x, y, 8)) consider({ z: s.z, kind: 'stroke', id: s.id });
    for (const t of st.texts) {
      const b = textBBox(t);
      if (x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY) consider({ z: t.z, kind: 'text', id: t.id });
    }
    // Images sit under the ink, so ink drawn on an image wins only where it is.
    for (const i of st.images) if (boxContains(i, x, y)) consider({ z: i.z - 1e9, kind: 'image', id: i.id });
    const hit = best as Hit | null;
    if (!hit) return false;
    this.setSelection(
      page.key,
      index,
      new Set(hit.kind === 'stroke' ? [hit.id] : []),
      new Set(hit.kind === 'text' ? [hit.id] : []),
      new Set(hit.kind === 'image' ? [hit.id] : []),
    );
    return true;
  }

  private setSelection(pageKey: string, pageIndex: number, strokeIds: Set<string>, textIds: Set<string>, imageIds: Set<string> = new Set()) {
    const st = this.states.get(pageKey);
    const previous = this.selection?.pageKey;
    if (!st || (!strokeIds.size && !textIds.size && !imageIds.size)) {
      this.selection = null;
      if (previous) this.rebuild(previous, false);
      this.emit();
      return;
    }
    const boxes = [
      ...st.strokes.filter((s) => strokeIds.has(s.id)).map(inkBBox),
      ...st.texts.filter((t) => textIds.has(t.id)).map(textBBox),
      ...st.images.filter((i) => imageIds.has(i.id)).map(boxBBox),
    ];
    if (!boxes.length) {
      this.selection = null;
      if (previous) this.rebuild(previous, false);
      this.emit();
      return;
    }
    this.selection = { pageKey, pageIndex, strokeIds, textIds, imageIds, bbox: unionBBox(boxes)! };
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
    const ox = sel.bbox.minX;
    const oy = sel.bbox.minY;
    const t = { dx, dy, scale, originX: ox, originY: oy };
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
          x: ox + (x.x - ox) * scale + dx,
          y: oy + (x.y - oy) * scale + dy,
          width: x.width * scale,
          fontSize: Math.max(8, x.fontSize * scale),
        },
      }));
    const imageOps: HistoryOp[] = st.images
      .filter((i) => sel.imageIds.has(i.id))
      .map((i) => {
        // Scale the centre about the origin so rotated images stay in place.
        const cx = ox + (i.x + i.width / 2 - ox) * scale + dx;
        const cy = oy + (i.y + i.height / 2 - oy) * scale + dy;
        const w = Math.max(4, i.width * scale);
        const h = Math.max(4, i.height * scale);
        return { kind: 'image' as const, pageKey: sel.pageKey, before: i, after: { ...i, x: cx - w / 2, y: cy - h / 2, width: w, height: h } };
      });
    this.apply({ kind: 'batch', ops: [{ kind: 'ink', pageKey: sel.pageKey, removed: before, added: after }, ...textOps, ...imageOps] }, true);
    this.setSelection(sel.pageKey, sel.pageIndex, sel.strokeIds, sel.textIds, sel.imageIds);
  }

  /** Centre of the selection's bounds (the rotation pivot). */
  selectionCenter(): [number, number] | null {
    const b = this.selection?.bbox;
    return b ? [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2] : null;
  }

  /**
   * Rotates the selection by `angle` radians (clockwise on screen) about the
   * centre of its bounds. Ink and images turn; text boxes move with the
   * selection but stay upright so they remain readable and editable.
   */
  rotateSelection(angle: number) {
    const sel = this.selection;
    const st = sel && this.states.get(sel.pageKey);
    const a = normalizeAngle(angle);
    if (!sel || !st || Math.abs(a) < 1e-4) return;
    const [cx, cy] = this.selectionCenter()!;
    const before = st.strokes.filter((s) => sel.strokeIds.has(s.id));
    const after = before.map((s) => {
      const points = rotatePoints(s.points, a, cx, cy);
      return { ...s, points, bbox: computeBBox(points) };
    });
    const textOps: HistoryOp[] = st.texts
      .filter((x) => sel.textIds.has(x.id))
      .map((x) => {
        const h = textHeight(x);
        const [nx, ny] = rotatePoint(x.x + x.width / 2, x.y + h / 2, a, cx, cy);
        return { kind: 'text' as const, pageKey: sel.pageKey, before: x, after: { ...x, x: nx - x.width / 2, y: ny - h / 2 } };
      });
    const imageOps: HistoryOp[] = st.images
      .filter((i) => sel.imageIds.has(i.id))
      .map((i) => {
        const [nx, ny] = rotatePoint(i.x + i.width / 2, i.y + i.height / 2, a, cx, cy);
        return {
          kind: 'image' as const,
          pageKey: sel.pageKey,
          before: i,
          after: { ...i, x: nx - i.width / 2, y: ny - i.height / 2, rotation: normalizeAngle(i.rotation + a) },
        };
      });
    this.apply({ kind: 'batch', ops: [{ kind: 'ink', pageKey: sel.pageKey, removed: before, added: after }, ...textOps, ...imageOps] }, true);
    this.setSelection(sel.pageKey, sel.pageIndex, sel.strokeIds, sel.textIds, sel.imageIds);
  }

  /** Copies the selection, offset slightly, on top of everything, and selects the copy. */
  duplicateSelection(): boolean {
    const sel = this.selection;
    const st = sel && this.states.get(sel.pageKey);
    const page = sel && this.page(sel.pageKey);
    if (!sel || !st || !page) return false;
    // Keep the copy on the page: shift the other way near the bottom-right edge.
    const off = (min: number, max: number, limit: number) =>
      max + DUPLICATE_OFFSET <= limit ? DUPLICATE_OFFSET : min - DUPLICATE_OFFSET >= 0 ? -DUPLICATE_OFFSET : 0;
    const dx = off(sel.bbox.minX, sel.bbox.maxX, page.width);
    const dy = off(sel.bbox.minY, sel.bbox.maxY, page.height);
    let z = this.nextZ(st);
    const now = Date.now();
    const strokes = st.strokes
      .filter((s) => sel.strokeIds.has(s.id))
      .map((s): InkStroke => {
        const points = transformPoints(s.points, { dx, dy, scale: 1, originX: 0, originY: 0 });
        return { ...s, id: createId(), points, bbox: computeBBox(points), z: z++, createdAt: now };
      });
    const texts = st.texts.filter((t) => sel.textIds.has(t.id)).map((t): TextElement => ({ ...t, id: createId(), x: t.x + dx, y: t.y + dy, z: z++ }));
    const images = st.images.filter((i) => sel.imageIds.has(i.id)).map((i): ImageElement => ({ ...i, id: createId(), x: i.x + dx, y: i.y + dy, z: z++ }));
    if (!strokes.length && !texts.length && !images.length) return false;
    this.apply(
      {
        kind: 'batch',
        ops: [
          { kind: 'ink', pageKey: sel.pageKey, removed: [], added: strokes },
          ...texts.map((t): HistoryOp => ({ kind: 'text', pageKey: sel.pageKey, before: null, after: t })),
          ...images.map((i): HistoryOp => ({ kind: 'image', pageKey: sel.pageKey, before: null, after: i })),
        ],
      },
      true,
    );
    this.setSelection(
      sel.pageKey,
      sel.pageIndex,
      new Set(strokes.map((s) => s.id)),
      new Set(texts.map((t) => t.id)),
      new Set(images.map((i) => i.id)),
    );
    return true;
  }

  deleteSelection() {
    const sel = this.selection;
    const st = sel && this.states.get(sel.pageKey);
    if (!sel || !st) return;
    const removed = st.strokes.filter((s) => sel.strokeIds.has(s.id));
    const textOps: HistoryOp[] = st.texts
      .filter((x) => sel.textIds.has(x.id))
      .map((x) => ({ kind: 'text' as const, pageKey: sel.pageKey, before: x, after: null }));
    const imageOps: HistoryOp[] = st.images
      .filter((i) => sel.imageIds.has(i.id))
      .map((i) => ({ kind: 'image' as const, pageKey: sel.pageKey, before: i, after: null }));
    this.selection = null;
    this.apply({ kind: 'batch', ops: [{ kind: 'ink', pageKey: sel.pageKey, removed, added: [] }, ...textOps, ...imageOps] }, true);
  }

  /** Recolours the selected strokes (and text). Images keep their colours. */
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
