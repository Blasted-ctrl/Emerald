/**
 * @jest-environment node
 *
 * Performance budget for the handwriting engine on a dense page, measured in
 * Node (a desktop CPU is a few times faster than the tablet's, so budgets
 * leave room). Run with: npx jest tests/perf
 */
import { encodePoints, decodePoints } from '@/features/ink/encoding';
import { computeBBox, strokeHitsCircle } from '@/features/ink/geometry';
import { strokeOutline } from '@/features/ink/outline';

/** A handwriting-like stroke: a wavy line with varying pressure. */
function stroke(seed: number, n: number): number[] {
  const pts: number[] = [];
  const x0 = (seed * 37) % 900;
  const y0 = (seed * 53) % 1350;
  for (let i = 0; i < n; i++) pts.push(x0 + i * 0.8, y0 + Math.sin(i / 6 + seed) * 6, 0.3 + 0.4 * Math.abs(Math.sin(i / 11)));
  return pts;
}

function time(fn: () => void, runs = 3): number {
  let best = Infinity;
  for (let r = 0; r < runs; r++) {
    const t = performance.now();
    fn();
    best = Math.min(best, performance.now() - t);
  }
  return best;
}

// A dense lecture page: 1,500 strokes of 60 points (about 90,000 points).
const PAGE = Array.from({ length: 1500 }, (_, i) => stroke(i, 60));
const STROKES = PAGE.map((points) => ({ points, bbox: computeBBox(points), width: 2.2 }));

describe('ink engine performance (dense page)', () => {
  it('outlines a whole page fast enough to record its picture', () => {
    const ms = time(() => {
      for (const p of PAGE) strokeOutline(p, { tool: 'pen', width: 2.2 } as never);
    });
    console.log(`outline 1500 strokes: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(400);
  });

  it('encodes and decodes a page for storage quickly', () => {
    const ms = time(() => {
      for (const p of PAGE) decodePoints(encodePoints(p));
    });
    console.log(`encode+decode 1500 strokes: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(200);
  });

  it('hit-tests the eraser against every stroke within a frame', () => {
    // One eraser move on a dense page must stay well under a 16 ms frame.
    const ms = time(() => {
      for (let k = 0; k < 10; k++) for (const s of STROKES) strokeHitsCircle(s, 450 + k, 700, 10);
    }, 5) / 10;
    console.log(`eraser hit test per move: ${ms.toFixed(2)} ms`);
    expect(ms).toBeLessThan(8);
  });
});
