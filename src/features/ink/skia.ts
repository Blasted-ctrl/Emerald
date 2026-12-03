import { BlendMode, PaintStyle, Skia, StrokeCap, type SkCanvas, type SkPaint, type SkPath, type SkPicture } from '@shopify/react-native-skia';

import { decodedImage, imageFailed } from './images';
import { strokeOutline } from './outline';
import type { PaperTone } from '@/types/models';

import { PAPER_TONES, paperGeometry } from './paper';
import type { ImageElement, InkStroke, InkTool, PaperTemplate, TextElement } from './types';

/**
 * Turns an outline polygon into a smooth closed path by drawing quadratic
 * curves through edge midpoints. Runs on either thread.
 */
export function outlineToPath(outline: readonly number[]): SkPath {
  'worklet';
  const b = Skia.PathBuilder.Make();
  const n = outline.length / 2;
  if (n < 3) return b.build();
  const mx = (outline[0]! + outline[2]!) / 2;
  const my = (outline[1]! + outline[3]!) / 2;
  b.moveTo(mx, my);
  for (let i = 1; i <= n; i++) {
    const cx = outline[(i % n) * 2]!;
    const cy = outline[(i % n) * 2 + 1]!;
    const nx = outline[((i + 1) % n) * 2]!;
    const ny = outline[((i + 1) % n) * 2 + 1]!;
    b.quadTo(cx, cy, (cx + nx) / 2, (cy + ny) / 2);
  }
  b.close();
  return b.build();
}

export function inkPath(points: readonly number[], tool: InkTool, width: number): SkPath {
  'worklet';
  return outlineToPath(strokeOutline(points, { tool, width }));
}

/** Polyline path for dashed overlays (lasso, selection). Flat [x, y, ...]. */
export function polylinePath(points: readonly number[], close: boolean): SkPath {
  'worklet';
  const b = Skia.PathBuilder.Make();
  if (points.length >= 2) {
    b.moveTo(points[0]!, points[1]!);
    for (let i = 2; i < points.length; i += 2) b.lineTo(points[i]!, points[i + 1]!);
    if (close) b.close();
  }
  return b.build();
}

const paintCache = new Map<string, SkPaint>();

function fillPaint(color: string, opacity: number, multiply: boolean): SkPaint {
  const key = `${color}|${opacity}|${multiply}`;
  let p = paintCache.get(key);
  if (!p) {
    p = Skia.Paint();
    p.setAntiAlias(true);
    p.setColor(Skia.Color(color));
    p.setAlphaf(opacity);
    p.setStyle(PaintStyle.Fill);
    if (multiply) p.setBlendMode(BlendMode.Multiply);
    paintCache.set(key, p);
  }
  return p;
}

/** Highlighter ink sits under pen ink and multiplies, like a real marker. */
export function drawStrokes(canvas: SkCanvas, strokes: readonly InkStroke[]): void {
  for (const pass of [true, false]) {
    for (const s of strokes) {
      if ((s.tool === 'highlighter') !== pass) continue;
      const path = inkPath(s.points, s.tool, s.width);
      canvas.drawPath(path, fillPaint(s.color, s.opacity, s.tool === 'highlighter'));
    }
  }
}

export function recordStrokes(
  strokes: readonly InkStroke[],
  width: number,
  height: number,
  images: readonly ImageElement[] = [],
): SkPicture {
  const recorder = Skia.PictureRecorder();
  const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, width, height));
  if (images.length) drawImages(canvas, images);
  drawStrokes(canvas, strokes);
  return recorder.finishRecordingAsPicture();
}

let imagePaint: SkPaint | null = null;
let placeholderFill: SkPaint | null = null;
let placeholderLine: SkPaint | null = null;

/**
 * Draws page images (under the ink). An image that is still loading, or
 * whose file is missing, shows as a quiet placeholder of the same size, so
 * the layout never jumps and a missing file is visible rather than silent.
 */
export function drawImages(canvas: SkCanvas, images: readonly ImageElement[]): void {
  imagePaint ??= (() => {
    const p = Skia.Paint();
    p.setAntiAlias(true);
    return p;
  })();
  for (const img of images) {
    const cx = img.x + img.width / 2;
    const cy = img.y + img.height / 2;
    canvas.save();
    if (img.rotation) canvas.rotate((img.rotation * 180) / Math.PI, cx, cy);
    const dest = Skia.XYWHRect(img.x, img.y, img.width, img.height);
    const decoded = decodedImage(img.file);
    if (decoded) {
      canvas.drawImageRect(decoded, Skia.XYWHRect(0, 0, decoded.width(), decoded.height()), dest, imagePaint);
    } else {
      placeholderFill ??= (() => {
        const p = Skia.Paint();
        p.setColor(Skia.Color('rgba(120,130,140,0.12)'));
        return p;
      })();
      placeholderLine ??= (() => {
        const p = Skia.Paint();
        p.setAntiAlias(true);
        p.setStyle(PaintStyle.Stroke);
        p.setStrokeWidth(1.5);
        p.setColor(Skia.Color('rgba(80,90,100,0.45)'));
        return p;
      })();
      canvas.drawRect(dest, placeholderFill);
      canvas.drawRect(dest, placeholderLine);
      if (imageFailed(img.file)) {
        canvas.drawLine(img.x, img.y, img.x + img.width, img.y + img.height, placeholderLine);
        canvas.drawLine(img.x + img.width, img.y, img.x, img.y + img.height, placeholderLine);
      }
    }
    canvas.restore();
  }
}

export function drawPaper(
  canvas: SkCanvas,
  template: PaperTemplate,
  width: number,
  height: number,
  tone: PaperTone = 'white',
): void {
  const PAPER_COLORS = PAPER_TONES[tone];
  const bg = Skia.Paint();
  bg.setColor(Skia.Color(PAPER_COLORS.paper));
  canvas.drawRect(Skia.XYWHRect(0, 0, width, height), bg);
  const g = paperGeometry(template, width, height);
  const line = (color: string, w: number) => {
    const p = Skia.Paint();
    p.setAntiAlias(true);
    p.setColor(Skia.Color(color));
    p.setStyle(PaintStyle.Stroke);
    p.setStrokeWidth(w);
    p.setStrokeCap(StrokeCap.Butt);
    return p;
  };
  const minor = line(PAPER_COLORS.minor, 0.9);
  const major = line(PAPER_COLORS.major, 1.3);
  const accent = line(PAPER_COLORS.accent, 1.3);
  for (const l of g.lines) {
    canvas.drawLine(l.x1, l.y1, l.x2, l.y2, l.weight === 'major' ? major : l.weight === 'accent' ? accent : minor);
  }
  if (g.dots.length) {
    const dot = Skia.Paint();
    dot.setAntiAlias(true);
    dot.setColor(Skia.Color(PAPER_COLORS.dot));
    for (let i = 0; i < g.dots.length; i += 2) canvas.drawCircle(g.dots[i]!, g.dots[i + 1]!, 1.6, dot);
  }
}

const paperCache = new Map<string, SkPicture>();

export function paperPicture(
  template: PaperTemplate,
  width: number,
  height: number,
  tone: PaperTone = 'white',
): SkPicture {
  const key = `${template}|${width}|${height}|${tone}`;
  let pic = paperCache.get(key);
  if (!pic) {
    const recorder = Skia.PictureRecorder();
    const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, width, height));
    drawPaper(canvas, template, width, height, tone);
    pic = recorder.finishRecordingAsPicture();
    paperCache.set(key, pic);
  }
  return pic;
}

/** Draws text boxes for export/thumbnails (on screen they are native Text views). */
export function drawTexts(canvas: SkCanvas, texts: readonly TextElement[]): void {
  for (const t of texts) {
    const font = Skia.Font(undefined, t.fontSize);
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setColor(Skia.Color(t.color));
    const lineHeight = t.fontSize * 1.3;
    let y = t.y + t.fontSize;
    for (const line of wrapText(t.text, t.width, (s) => font.measureText(s).width)) {
      canvas.drawText(line, t.x, y, paint, font);
      y += lineHeight;
    }
  }
}

export function wrapText(text: string, width: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/(\s+)/)) {
      const next = line + word;
      if (line && measure(next.trimEnd()) > width) {
        out.push(line.trimEnd());
        line = word.trimStart();
      } else {
        line = next;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}
