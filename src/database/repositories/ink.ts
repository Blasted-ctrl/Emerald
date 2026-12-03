import { decodePoints, encodePoints } from '@/features/ink/encoding';
import { computeBBox } from '@/features/ink/geometry';
import type { ImageElement, InkStroke, InkTool, TextElement } from '@/features/ink/types';
import type { ID } from '@/types/models';

import type { SqlDatabase, SqlValue } from '../types';

/**
 * Where a page's ink lives. Notebook pages and PDF pages share the editor;
 * only the storage differs.
 */
export type InkTarget =
  | { kind: 'notebook'; pageId: ID }
  | { kind: 'pdf'; documentId: ID; pageIndex: number };

/** Images exist on notebook pages only; PDF pages always load an empty list. */
export type PageInk = { strokes: InkStroke[]; texts: TextElement[]; images: ImageElement[] };

type StrokeRow = {
  id: string;
  tool: string;
  color: string;
  width: number;
  opacity: number;
  points: Uint8Array;
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
  z: number;
  created_at: number;
};

type AnnotationRow = {
  id: string;
  kind: 'ink' | 'highlight' | 'text';
  data: string;
  points: Uint8Array | null;
  min_x: number | null;
  min_y: number | null;
  max_x: number | null;
  max_y: number | null;
  z: number;
  created_at: number;
};

type ElementRow = { id: string; kind: string; data: string; z: number };

type ImageRow = {
  id: string;
  file_path: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  z: number;
};

function rowToImage(r: ImageRow): ImageElement {
  return { id: r.id, kind: 'image', file: r.file_path, x: r.x, y: r.y, width: r.width, height: r.height, rotation: r.rotation, z: r.z };
}

function toBytes(v: unknown): Uint8Array {
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (Array.isArray(v)) return Uint8Array.from(v as number[]);
  return new Uint8Array(0);
}

function rowToStroke(r: StrokeRow): InkStroke {
  return {
    id: r.id,
    tool: r.tool as InkTool,
    color: r.color,
    width: r.width,
    opacity: r.opacity,
    points: decodePoints(toBytes(r.points)),
    bbox: { minX: r.min_x, minY: r.min_y, maxX: r.max_x, maxY: r.max_y },
    z: r.z,
    createdAt: r.created_at,
  };
}

function parseText(id: string, z: number, data: string): TextElement | null {
  try {
    const d = JSON.parse(data) as Partial<TextElement>;
    if (typeof d.x !== 'number' || typeof d.y !== 'number' || typeof d.text !== 'string') return null;
    return {
      id,
      kind: 'text',
      x: d.x,
      y: d.y,
      width: typeof d.width === 'number' ? d.width : 300,
      text: d.text,
      fontSize: typeof d.fontSize === 'number' ? d.fontSize : 22,
      color: typeof d.color === 'string' ? d.color : '#1B1F24',
      z,
    };
  } catch {
    return null;
  }
}

function textData(t: TextElement): string {
  return JSON.stringify({ x: t.x, y: t.y, width: t.width, text: t.text, fontSize: t.fontSize, color: t.color });
}

/** Normalises points and recomputes the bounding box before saving. */
export function withBBox(stroke: InkStroke): InkStroke {
  return { ...stroke, bbox: computeBBox(stroke.points) };
}

export const inkRepo = {
  async load(db: SqlDatabase, target: InkTarget): Promise<PageInk> {
    if (target.kind === 'notebook') {
      const [strokes, elements, images] = await Promise.all([
        db.getAllAsync<StrokeRow>('SELECT * FROM strokes WHERE page_id = ? ORDER BY z, created_at', [target.pageId]),
        db.getAllAsync<ElementRow>(
          "SELECT id, kind, data, z FROM page_elements WHERE page_id = ? AND kind = 'text' ORDER BY z",
          [target.pageId],
        ),
        db.getAllAsync<ImageRow>('SELECT * FROM page_images WHERE page_id = ? ORDER BY z, created_at', [target.pageId]),
      ]);
      return {
        strokes: strokes.map(rowToStroke),
        texts: elements.map((e) => parseText(e.id, e.z, e.data)).filter((t): t is TextElement => !!t),
        images: images.map(rowToImage),
      };
    }
    const rows = await db.getAllAsync<AnnotationRow>(
      'SELECT * FROM pdf_annotations WHERE document_id = ? AND page_index = ? ORDER BY z, created_at',
      [target.documentId, target.pageIndex],
    );
    const strokes: InkStroke[] = [];
    const texts: TextElement[] = [];
    for (const r of rows) {
      if (r.kind === 'text') {
        const t = parseText(r.id, r.z, r.data);
        if (t) texts.push(t);
        continue;
      }
      if (!r.points) continue;
      let style: { tool?: InkTool; color?: string; width?: number; opacity?: number } = {};
      try {
        style = JSON.parse(r.data);
      } catch {
        // keep defaults
      }
      strokes.push({
        id: r.id,
        tool: style.tool ?? (r.kind === 'highlight' ? 'highlighter' : 'pen'),
        color: style.color ?? '#1B1F24',
        width: style.width ?? 3,
        opacity: style.opacity ?? 1,
        points: decodePoints(toBytes(r.points)),
        bbox: { minX: r.min_x ?? 0, minY: r.min_y ?? 0, maxX: r.max_x ?? 0, maxY: r.max_y ?? 0 },
        z: r.z,
        createdAt: r.created_at,
      });
    }
    return { strokes, texts, images: [] };
  },

  async addStrokes(db: SqlDatabase, target: InkTarget, strokes: InkStroke[]): Promise<void> {
    if (!strokes.length) return;
    await db.transaction(async () => {
      for (const s of strokes) await insertStroke(db, target, s);
    });
  },

  async removeStrokes(db: SqlDatabase, target: InkTarget, ids: readonly ID[]): Promise<void> {
    if (!ids.length) return;
    const table = target.kind === 'notebook' ? 'strokes' : 'pdf_annotations';
    await db.transaction(async () => {
      for (const id of ids) await db.runAsync(`DELETE FROM ${table} WHERE id = ?`, [id]);
    });
  },

  /** Replaces strokes by id (used for move/resize). */
  async updateStrokes(db: SqlDatabase, target: InkTarget, strokes: InkStroke[]): Promise<void> {
    if (!strokes.length) return;
    await db.transaction(async () => {
      for (const s of strokes) {
        const b = s.bbox;
        if (target.kind === 'notebook') {
          await db.runAsync(
            'UPDATE strokes SET points = ?, min_x = ?, min_y = ?, max_x = ?, max_y = ?, color = ?, width = ? WHERE id = ?',
            [encodePoints(s.points), b.minX, b.minY, b.maxX, b.maxY, s.color, s.width, s.id],
          );
        } else {
          await db.runAsync(
            'UPDATE pdf_annotations SET points = ?, min_x = ?, min_y = ?, max_x = ?, max_y = ?, data = ?, updated_at = ? WHERE id = ?',
            [encodePoints(s.points), b.minX, b.minY, b.maxX, b.maxY, strokeStyleJson(s), Date.now(), s.id],
          );
        }
      }
    });
    await touch(db, target);
  },

  async upsertText(db: SqlDatabase, target: InkTarget, t: TextElement): Promise<void> {
    const now = Date.now();
    if (target.kind === 'notebook') {
      await db.runAsync(
        `INSERT INTO page_elements (id, page_id, kind, data, z, created_at, updated_at) VALUES (?, ?, 'text', ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data, z = excluded.z, updated_at = excluded.updated_at`,
        [t.id, target.pageId, textData(t), t.z, now, now],
      );
    } else {
      await db.runAsync(
        `INSERT INTO pdf_annotations (id, document_id, page_index, kind, data, z, created_at, updated_at) VALUES (?, ?, ?, 'text', ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data, z = excluded.z, updated_at = excluded.updated_at`,
        [t.id, target.documentId, target.pageIndex, textData(t), t.z, now, now],
      );
    }
    await touch(db, target);
  },

  /** Saves an image placed on a notebook page (insert or update by id). PDF pages do not hold images. */
  async upsertImage(db: SqlDatabase, target: InkTarget, img: ImageElement): Promise<void> {
    if (target.kind !== 'notebook') return;
    const now = Date.now();
    await db.runAsync(
      `INSERT INTO page_images (id, page_id, file_path, x, y, width, height, rotation, z, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET page_id = excluded.page_id, file_path = excluded.file_path, x = excluded.x, y = excluded.y,
         width = excluded.width, height = excluded.height, rotation = excluded.rotation, z = excluded.z, updated_at = excluded.updated_at`,
      [img.id, target.pageId, img.file, img.x, img.y, Math.max(0.01, img.width), Math.max(0.01, img.height), img.rotation, img.z, now, now],
    );
    await touch(db, target);
  },

  /** Removes the image from the page. The file stays until no page refers to it (see unusedImageFiles). */
  async removeImage(db: SqlDatabase, target: InkTarget, id: ID): Promise<void> {
    if (target.kind !== 'notebook') return;
    await db.runAsync('DELETE FROM page_images WHERE id = ?', [id]);
    await touch(db, target);
  },

  /** Of the given stored image files, the ones no page refers to any more. */
  async unusedImageFiles(db: SqlDatabase, files: readonly string[]): Promise<string[]> {
    if (!files.length) return [];
    const used = new Set(
      (await db.getAllAsync<{ file_path: string }>('SELECT DISTINCT file_path FROM page_images')).map((r) => r.file_path),
    );
    return files.filter((f) => !used.has(f));
  },

  async removeText(db: SqlDatabase, target: InkTarget, id: ID): Promise<void> {
    const table = target.kind === 'notebook' ? 'page_elements' : 'pdf_annotations';
    await db.runAsync(`DELETE FROM ${table} WHERE id = ?`, [id]);
    await touch(db, target);
  },
};

function strokeStyleJson(s: InkStroke): string {
  return JSON.stringify({ tool: s.tool, color: s.color, width: s.width, opacity: s.opacity });
}

async function insertStroke(db: SqlDatabase, target: InkTarget, s: InkStroke) {
  const b = s.bbox;
  const params: SqlValue[] =
    target.kind === 'notebook'
      ? [s.id, target.pageId, s.tool, s.color, s.width, s.opacity, encodePoints(s.points), b.minX, b.minY, b.maxX, b.maxY, s.z, s.createdAt]
      : [
          s.id,
          target.documentId,
          target.pageIndex,
          s.tool === 'highlighter' ? 'highlight' : 'ink',
          strokeStyleJson(s),
          encodePoints(s.points),
          b.minX,
          b.minY,
          b.maxX,
          b.maxY,
          s.z,
          s.createdAt,
          s.createdAt,
        ];
  if (target.kind === 'notebook') {
    await db.runAsync(
      `INSERT OR REPLACE INTO strokes (id, page_id, tool, color, width, opacity, points, min_x, min_y, max_x, max_y, z, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params,
    );
    await db.runAsync('UPDATE notebook_pages SET updated_at = ? WHERE id = ?', [Date.now(), target.pageId]);
  } else {
    await db.runAsync(
      `INSERT OR REPLACE INTO pdf_annotations (id, document_id, page_index, kind, data, points, min_x, min_y, max_x, max_y, z, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params,
    );
  }
}

async function touch(db: SqlDatabase, target: InkTarget) {
  if (target.kind === 'notebook') {
    await db.runAsync('UPDATE notebook_pages SET updated_at = ? WHERE id = ?', [Date.now(), target.pageId]);
  }
}
