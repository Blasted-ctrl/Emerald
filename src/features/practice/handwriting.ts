import { base64ToBytes, bytesToBase64, decodePoints, encodePoints } from '@/features/ink/encoding';
import { computeBBox } from '@/features/ink/geometry';
import { PAGE_WIDTH, type InkStroke } from '@/features/ink/types';

import type { HandwrittenResponse } from './model';

/** Answer box proportions in page units (1000 wide). */
export const PAD_WIDTH = PAGE_WIDTH;
export const PAD_HEIGHT = 620;
export const PAD_INK_COLOR = '#1B1F24';
export const PAD_INK_WIDTH = 3.4;

export function strokesToResponse(strokes: readonly InkStroke[]): HandwrittenResponse | null {
  if (!strokes.length) return null;
  return {
    v: 1,
    width: PAD_WIDTH,
    height: PAD_HEIGHT,
    strokes: strokes.map((s) => ({ tool: 'pen', color: s.color, width: s.width, points: bytesToBase64(encodePoints(s.points)) })),
  };
}

export function responseToStrokes(response: HandwrittenResponse | null): InkStroke[] {
  if (!response) return [];
  const out: InkStroke[] = [];
  response.strokes.forEach((s, i) => {
    let points: number[];
    try {
      points = decodePoints(base64ToBytes(s.points));
    } catch {
      return;
    }
    if (points.length < 3) return;
    out.push({ id: `s${i}`, tool: 'pen', color: s.color, width: s.width, opacity: 1, points, bbox: computeBBox(points), z: i, createdAt: 0 });
  });
  return out;
}

export function encodeHandwriting(strokes: readonly InkStroke[]): string | null {
  const r = strokesToResponse(strokes);
  return r ? JSON.stringify(r) : null;
}
