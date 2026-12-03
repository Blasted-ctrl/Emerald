import { boxBBox, boxContains, normalizeAngle, rotatePoints } from '@/features/ink/geometry';
import { isScribble, scribbleTargets } from '@/features/ink/scribble';
import {
  recognizeShape,
  rulerEdgeAt,
  rulerPartAt,
  simplifyIndices,
  snapAngle,
  snapToRulerEdge,
  straightenAlong,
} from '@/features/ink/snap';
import type { InkStroke } from '@/features/ink/types';

/** Points along a polyline through `corners` (flat x, y), with a little hand wobble. */
function trace(corners: number[], perEdge = 20, wobble = 1.2): number[] {
  const out: number[] = [];
  let k = 0;
  for (let i = 0; i + 3 < corners.length + 1 && i + 2 < corners.length; i += 2) {
    const [x0, y0, x1, y1] = [corners[i]!, corners[i + 1]!, corners[i + 2]!, corners[i + 3]!];
    for (let s = 0; s < perEdge; s++) {
      const t = s / perEdge;
      const j = Math.sin(k++ * 1.7) * wobble;
      out.push(x0 + (x1 - x0) * t + j, y0 + (y1 - y0) * t - j, 0.6);
    }
  }
  out.push(corners[corners.length - 2]!, corners[corners.length - 1]!, 0.6);
  return out;
}

function circle(cx: number, cy: number, rx: number, ry: number, n = 60, wobble = 1.5): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const j = Math.sin(i * 2.3) * wobble;
    out.push(cx + Math.cos(a) * (rx + j), cy + Math.sin(a) * (ry + j), 0.5);
  }
  return out;
}

/** Cursive-like "mmm": arches moving steadily to the right. */
function arches(x0: number, y0: number, count: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= count * 20; i++) {
    const t = i / 20;
    out.push(x0 + t * 22, y0 - Math.abs(Math.sin(t * Math.PI)) * 30, 0.5);
  }
  return out;
}

/** A zig-zag scribble across [x0, x1] going down from y0, `passes` times. */
function zigzag(x0: number, x1: number, y0: number, passes: number, dy = 4): number[] {
  const corners: number[] = [];
  for (let i = 0; i <= passes; i++) corners.push(i % 2 ? x1 : x0, y0 + i * dy);
  return trace(corners, 12, 0.6);
}

const stroke = (id: string, points: number[]): InkStroke => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i += 3) {
    minX = Math.min(minX, points[i]!);
    maxX = Math.max(maxX, points[i]!);
    minY = Math.min(minY, points[i + 1]!);
    maxY = Math.max(maxY, points[i + 1]!);
  }
  return { id, tool: 'pen', color: '#000', width: 3, opacity: 1, points, bbox: { minX, minY, maxX, maxY }, z: 0, createdAt: 0 };
};

describe('shape recognition (hold to straighten)', () => {
  it('simplifies a straight run to its ends', () => {
    expect(simplifyIndices([0, 0, 5, 0.2, 10, -0.1, 20, 0], 1)).toEqual([0, 3]);
  });

  it('straightens a wobbly line to its endpoints', () => {
    const r = recognizeShape(trace([10, 10, 300, 40], 40));
    expect(r?.kind).toBe('line');
    expect(r!.points).toHaveLength(6);
    expect(r!.points[0]).toBeCloseTo(10, 0);
    expect(r!.points[3]).toBeCloseTo(300, 0);
  });

  it('turns an open corner into a straight polyline', () => {
    const r = recognizeShape(trace([0, 0, 200, 0, 200, 150]));
    expect(r?.kind).toBe('polyline');
    expect(r!.points.length / 3).toBe(3);
  });

  it('recognises an axis-aligned rectangle and snaps it to its bounds', () => {
    const r = recognizeShape(trace([100, 100, 400, 102, 398, 300, 101, 298, 100, 104]));
    expect(r?.kind).toBe('rectangle');
    expect(r!.points.length / 3).toBe(5);
    const xs = r!.points.filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBeLessThan(102);
    expect(Math.max(...xs)).toBeGreaterThan(397);
  });

  it('keeps a tilted quadrilateral as straight edges', () => {
    const r = recognizeShape(trace([200, 50, 350, 200, 200, 350, 50, 200, 198, 54]));
    expect(['quad', 'ellipse']).toContain(r?.kind);
    expect(r?.kind).toBe('quad');
  });

  it('recognises a triangle', () => {
    const r = recognizeShape(trace([100, 300, 250, 50, 400, 300, 104, 298]));
    expect(r?.kind).toBe('triangle');
    expect(r!.points.length / 3).toBe(4);
  });

  it('recognises circles and ellipses', () => {
    expect(recognizeShape(circle(300, 300, 100, 100))?.kind).toBe('ellipse');
    expect(recognizeShape(circle(300, 300, 160, 70))?.kind).toBe('ellipse');
  });

  it('leaves handwriting alone', () => {
    expect(recognizeShape(arches(0, 100, 5))).toBeNull();
    expect(recognizeShape([0, 0, 0.5, 3, 3, 0.5])).toBeNull();
  });
});

describe('scribble to erase', () => {
  it('detects a back-and-forth scribble', () => {
    expect(isScribble(zigzag(100, 260, 100, 6))).toBe(true);
  });

  it('does not treat writing or shapes as a scribble', () => {
    expect(isScribble(arches(0, 100, 6))).toBe(false);
    expect(isScribble(trace([0, 0, 300, 0], 40))).toBe(false);
    expect(isScribble(circle(200, 200, 80, 80))).toBe(false);
    expect(isScribble(zigzag(100, 260, 100, 2))).toBe(false);
  });

  it('erases only strokes mostly under the scribble', () => {
    const word = stroke('word', arches(110, 120, 5));
    const elsewhere = stroke('far', trace([500, 500, 600, 520]));
    const crossing = stroke('long', trace([0, 115, 900, 115], 60));
    const targets = scribbleTargets(zigzag(100, 230, 85, 6, 8), [word, elsewhere, crossing]).map((s) => s.id);
    expect(targets).toEqual(['word']);
  });
});

describe('ruler', () => {
  it('finds which edge a point is next to', () => {
    // Horizontal ruler centred at (500, 500), 800 long, 80 wide.
    expect(rulerEdgeAt(500, 545, 500, 500, 0, 800, 80, 20)).toBe(1);
    expect(rulerEdgeAt(500, 455, 500, 500, 0, 800, 80, 20)).toBe(-1);
    expect(rulerEdgeAt(500, 500, 500, 500, 0, 800, 80, 20)).toBe(0);
    expect(rulerEdgeAt(500, 600, 500, 500, 0, 800, 80, 20)).toBe(0);
    expect(rulerPartAt(500, 500, 500, 500, 0, 800, 80, 30)).toBe(1);
    expect(rulerPartAt(860, 500, 500, 500, 0, 800, 80, 30)).toBe(2);
    expect(rulerPartAt(500, 700, 500, 500, 0, 800, 80, 30)).toBe(0);
  });

  it('projects onto the chosen edge, also when turned', () => {
    const [x, y] = snapToRulerEdge(530, 553, 500, 500, 0, 80, 1);
    expect(x).toBeCloseTo(530);
    expect(y).toBeCloseTo(540);
    const a = Math.PI / 4;
    const [x2, y2] = snapToRulerEdge(600, 600, 500, 500, a, 80, 1);
    // The edge passes 40 units from the centre along the normal (-sin a, cos a).
    const across = -(x2 - 500) * Math.sin(a) + (y2 - 500) * Math.cos(a);
    expect(across).toBeCloseTo(40);
  });

  it('straightens a guided stroke to its extremes', () => {
    const pts = [10, 0, 0.4, 50, 0, 0.6, 30, 0, 0.5, 80, 0, 0.5];
    expect(straightenAlong(pts, 0)).toEqual([10, 0, 0.5, 80, 0, 0.5]);
  });

  it('snaps angles to 15 degree steps only when close', () => {
    expect(snapAngle(Math.PI / 4 + 0.02)).toBeCloseTo(Math.PI / 4);
    expect(snapAngle(0.45)).toBe(0.45);
  });
});

describe('rotation helpers', () => {
  it('rotates points about a centre', () => {
    const out = rotatePoints([10, 0, 0.3], Math.PI / 2, 0, 0);
    expect(out[0]).toBeCloseTo(0);
    expect(out[1]).toBeCloseTo(10);
    expect(out[2]).toBe(0.3);
  });

  it('bounds and hit-tests rotated boxes', () => {
    const b = { x: 0, y: 0, width: 100, height: 20, rotation: Math.PI / 2 };
    const bb = boxBBox(b);
    expect(bb.minX).toBeCloseTo(40);
    expect(bb.maxX).toBeCloseTo(60);
    expect(bb.minY).toBeCloseTo(-40);
    expect(bb.maxY).toBeCloseTo(60);
    expect(boxContains(b, 50, -30)).toBe(true);
    expect(boxContains(b, 90, 10)).toBe(false);
  });

  it('normalises angles', () => {
    expect(normalizeAngle(Math.PI * 3)).toBeCloseTo(Math.PI);
    expect(normalizeAngle(-Math.PI * 1.5)).toBeCloseTo(Math.PI / 2);
  });
});
