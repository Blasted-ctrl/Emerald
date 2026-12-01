import { base64ToBytes, bytesToBase64, decodePoints, encodePoints } from '@/features/ink/encoding';
import {
  computeBBox,
  eraseFromStroke,
  isNearlyStraight,
  pointInPolygon,
  resample,
  shapePoints,
  strokeHitsCircle,
  strokeInLasso,
  transformPoints,
} from '@/features/ink/geometry';
import { strokeOutline, widthFor } from '@/features/ink/outline';
import { MM, paperGeometry } from '@/features/ink/paper';
import { A4_HEIGHT, PAGE_WIDTH, PAPER_TEMPLATES } from '@/features/ink/types';

const line = (x0: number, y0: number, x1: number, y1: number, n = 11) => {
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    pts.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 0.5);
  }
  return pts;
};

describe('stroke encoding', () => {
  it('round-trips within 1/8 unit and clamps pressure', () => {
    const pts = [12.3456, 789.01, 0.42, -5.5, 1413.9, 1.3, 999.99, 0.0625, -0.2];
    const back = decodePoints(encodePoints(pts));
    expect(back).toHaveLength(9);
    for (let i = 0; i < 9; i += 3) {
      expect(Math.abs(back[i]! - pts[i]!)).toBeLessThanOrEqual(1 / 16);
      expect(Math.abs(back[i + 1]! - pts[i + 1]!)).toBeLessThanOrEqual(1 / 16);
    }
    expect(back[5]).toBe(1);
    expect(back[8]).toBe(0);
  });

  it('uses 5 bytes per point plus a 6-byte header', () => {
    expect(encodePoints(line(0, 0, 10, 10, 100)).length).toBe(6 + 500);
  });

  it('rejects unknown versions and tolerates empty input', () => {
    const bytes = encodePoints([1, 2, 0.5]);
    bytes[0] = 9;
    expect(() => decodePoints(bytes)).toThrow(/Unsupported/);
    expect(decodePoints(new Uint8Array(0))).toEqual([]);
  });

  it('base64 round-trips arbitrary bytes', () => {
    for (const len of [0, 1, 2, 3, 4, 5, 64, 257]) {
      const bytes = Uint8Array.from({ length: len }, (_, i) => (i * 37 + 11) % 256);
      expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes));
    }
  });
});

describe('geometry', () => {
  const stroke = { points: line(100, 100, 300, 100), width: 4, bbox: computeBBox(line(100, 100, 300, 100)) };

  it('computes bounding boxes', () => {
    expect(computeBBox([1, 5, 0, -2, 9, 0, 4, -1, 0])).toEqual({ minX: -2, minY: -1, maxX: 4, maxY: 9 });
  });

  it('hit-tests with stroke width and eraser radius', () => {
    expect(strokeHitsCircle(stroke, 200, 105, 4)).toBe(true);
    expect(strokeHitsCircle(stroke, 200, 120, 4)).toBe(false);
    expect(strokeHitsCircle(stroke, 50, 100, 4)).toBe(false);
  });

  it('partial erase splits a stroke into two pieces', () => {
    const pieces = eraseFromStroke(stroke, 200, 100, 10);
    expect(pieces).not.toBeNull();
    expect(pieces).toHaveLength(2);
    const [a, b] = pieces!;
    expect(Math.max(...a!.filter((_, i) => i % 3 === 0))).toBeLessThan(190);
    expect(Math.min(...b!.filter((_, i) => i % 3 === 0))).toBeGreaterThan(210);
    expect(eraseFromStroke(stroke, 200, 300, 10)).toBeNull();
  });

  it('erasing the whole stroke leaves nothing', () => {
    const tiny = { points: line(0, 0, 4, 0, 3), width: 2, bbox: computeBBox(line(0, 0, 4, 0, 3)) };
    expect(eraseFromStroke(tiny, 2, 0, 20)).toEqual([]);
  });

  it('resamples long segments', () => {
    const r = resample([0, 0, 0, 10, 0, 1], 2);
    expect(r.length / 3).toBe(6);
    expect(r[r.length - 1]).toBe(1);
  });

  it('selects strokes inside a lasso', () => {
    const square = [0, 0, 400, 0, 400, 400, 0, 400];
    expect(pointInPolygon(200, 200, square)).toBe(true);
    expect(pointInPolygon(500, 200, square)).toBe(false);
    expect(strokeInLasso(stroke, square)).toBe(true);
    expect(strokeInLasso(stroke, [0, 0, 150, 0, 150, 400, 0, 400])).toBe(false);
  });

  it('transforms around an origin', () => {
    expect(transformPoints([10, 10, 0.3], { dx: 5, dy: -5, scale: 2, originX: 0, originY: 0 })).toEqual([25, 15, 0.3]);
  });

  it('builds shapes as closed strokes', () => {
    const rect = shapePoints('rect', 0, 0, 10, 20);
    expect(rect.slice(0, 2)).toEqual(rect.slice(-3, -1));
    const ellipse = shapePoints('ellipse', 0, 0, 100, 50);
    const b = computeBBox(ellipse);
    expect(b.maxX - b.minX).toBeCloseTo(100, 0);
    expect(b.maxY - b.minY).toBeCloseTo(50, 0);
  });

  it('detects nearly straight lines', () => {
    expect(isNearlyStraight(line(0, 0, 200, 10))).toBe(true);
    const bent = [...line(0, 0, 100, 0), ...line(100, 0, 100, 100)];
    expect(isNearlyStraight(bent)).toBe(false);
  });
});

describe('outline', () => {
  it('pen width follows pressure; highlighter is constant', () => {
    expect(widthFor('pen', 4, 1)).toBeCloseTo(4);
    expect(widthFor('pen', 4, 0)).toBeCloseTo(1.2);
    expect(widthFor('highlighter', 18, 0.1)).toBe(18);
  });

  it('produces a closed polygon enclosing the centreline', () => {
    const pts = line(0, 0, 100, 0);
    const poly = strokeOutline(pts, { tool: 'pen', width: 10 });
    expect(poly.length % 2).toBe(0);
    expect(pointInPolygon(50, 0, poly)).toBe(true);
    expect(pointInPolygon(50, 20, poly)).toBe(false);
    // Round caps extend past the endpoints.
    expect(Math.min(...poly.filter((_, i) => i % 2 === 0))).toBeLessThan(0);
  });

  it('renders a single tap as a dot', () => {
    const dot = strokeOutline([10, 10, 1], { tool: 'pen', width: 6 });
    expect(pointInPolygon(10, 10, dot)).toBe(true);
  });
});

describe('paper templates', () => {
  it('every template produces geometry inside the page', () => {
    for (const t of PAPER_TEMPLATES) {
      const g = paperGeometry(t.id, PAGE_WIDTH, A4_HEIGHT);
      for (const l of g.lines) {
        for (const v of [l.x1, l.x2]) expect(v).toBeGreaterThanOrEqual(-0.001);
        for (const v of [l.x1, l.x2]) expect(v).toBeLessThanOrEqual(PAGE_WIDTH + 0.001);
        for (const v of [l.y1, l.y2]) expect(v).toBeGreaterThanOrEqual(-0.001);
        for (const v of [l.y1, l.y2]) expect(v).toBeLessThanOrEqual(A4_HEIGHT + 0.001);
      }
    }
  });

  it('lined paper uses 8 mm rules and a margin', () => {
    const g = paperGeometry('lined', PAGE_WIDTH, A4_HEIGHT);
    const rules = g.lines.filter((l) => l.weight === 'minor');
    expect(rules[1]!.y1 - rules[0]!.y1).toBeCloseTo(8 * MM);
    expect(g.lines.some((l) => l.weight === 'accent')).toBe(true);
  });

  it('engineering paper has a major line every fifth line', () => {
    const g = paperGeometry('engineering', PAGE_WIDTH, A4_HEIGHT);
    expect(g.lines.filter((l) => l.weight === 'major').length).toBeGreaterThan(0);
  });

  it('dotted paper produces dots, blank produces nothing', () => {
    expect(paperGeometry('dotted', PAGE_WIDTH, A4_HEIGHT).dots.length).toBeGreaterThan(100);
    expect(paperGeometry('blank', PAGE_WIDTH, A4_HEIGHT)).toEqual({ lines: [], dots: [] });
  });
});
