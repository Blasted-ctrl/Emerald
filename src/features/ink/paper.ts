import { PAGE_WIDTH, type PaperTemplate } from './types';

/** Page units per millimetre on an A4-proportioned page (210 mm wide). */
export const MM = PAGE_WIDTH / 210;

export type PaperLine = { x1: number; y1: number; x2: number; y2: number; weight: 'minor' | 'major' | 'accent' };
export type PaperGeometry = { lines: PaperLine[]; dots: number[] };

/**
 * Geometry for each paper template, in page units. Kept separate from
 * drawing so it can be unit-tested and reused for export.
 */
export function paperGeometry(template: PaperTemplate, width: number, height: number): PaperGeometry {
  const lines: PaperLine[] = [];
  const dots: number[] = [];
  const h = (y: number, weight: PaperLine['weight'] = 'minor', x1 = 0, x2 = width) =>
    lines.push({ x1, y1: y, x2, y2: y, weight });
  const v = (x: number, weight: PaperLine['weight'] = 'minor', y1 = 0, y2 = height) =>
    lines.push({ x1: x, y1, x2: x, y2, weight });

  switch (template) {
    case 'blank':
      break;
    case 'lined': {
      const rule = 8 * MM;
      for (let y = 30 * MM; y < height - 10 * MM; y += rule) h(y);
      v(25 * MM, 'accent');
      break;
    }
    case 'grid': {
      const step = 5 * MM;
      for (let y = step; y < height; y += step) h(y);
      for (let x = step; x < width; x += step) v(x);
      break;
    }
    case 'dotted': {
      const step = 5 * MM;
      for (let y = step; y < height; y += step) for (let x = step; x < width; x += step) dots.push(x, y);
      break;
    }
    case 'engineering': {
      // Five squares per inch with a heavier line every inch.
      const step = 25.4 / 5 * MM;
      let i = 1;
      for (let y = step; y < height; y += step, i++) h(y, i % 5 === 0 ? 'major' : 'minor');
      i = 1;
      for (let x = step; x < width; x += step, i++) v(x, i % 5 === 0 ? 'major' : 'minor');
      break;
    }
    case 'cornell': {
      const top = 30 * MM;
      const cue = 63.5 * MM;
      const summary = height - 50 * MM;
      const rule = 8 * MM;
      h(top, 'accent');
      v(cue, 'accent', top, summary);
      h(summary, 'accent');
      for (let y = top + rule; y < summary; y += rule) h(y, 'minor', cue, width);
      break;
    }
    case 'isometric': {
      // Lines at 30°, 90° and 150°: equilateral triangle grid with 5 mm sides.
      const side = 5 * MM;
      const dx = side * Math.cos(Math.PI / 6);
      for (let x = 0; x <= width; x += dx) v(x);
      const slope = Math.tan(Math.PI / 6);
      const spacing = side;
      // y = slope * x + c, and y = -slope * x + c.
      for (let c = -width * slope; c <= height + width * slope; c += spacing) {
        addClipped(lines, 0, c, width, c + slope * width, width, height);
        addClipped(lines, 0, c, width, c - slope * width, width, height);
      }
      break;
    }
  }
  return { lines, dots };
}

/** Clips a segment to the page rectangle (Liang–Barsky) and adds it if visible. */
function addClipped(out: PaperLine[], x1: number, y1: number, x2: number, y2: number, w: number, h: number) {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const checks: [number, number][] = [
    [-dx, x1],
    [dx, w - x1],
    [-dy, y1],
    [dy, h - y1],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return;
      if (r < t1) t1 = r;
    }
  }
  if (t1 - t0 < 1e-6) return;
  out.push({ x1: x1 + t0 * dx, y1: y1 + t0 * dy, x2: x1 + t1 * dx, y2: y1 + t1 * dy, weight: 'minor' });
}

export const PAPER_COLORS = {
  paper: '#FFFFFF',
  minor: '#C9D3DD',
  major: '#93A3B4',
  accent: '#E8A4A4',
  dot: '#A9B5C2',
} as const;
