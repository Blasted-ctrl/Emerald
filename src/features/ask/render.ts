import { ImageFormat, PaintStyle, Skia } from '@shopify/react-native-skia';

import { db } from '@/database/client';
import { inkRepo } from '@/database/repositories/ink';
import { notebooksRepo } from '@/database/repositories/notebooks';
import type { Anchor } from '@/database/repositories/suggestions';
import { drawPaper, drawStrokes, drawTexts } from '@/features/ink/skia';
import type { ID } from '@/types/models';

/**
 * Images of a notebook page for Ask Emerald and live checks. Only ever
 * read the notes: nothing here writes ink.
 */

const MAX_SIDE = 1400;

async function loadPage(pageId: ID) {
  const [page] = await notebooksRepo.listPagesById(db(), [pageId]);
  if (!page) throw new Error('That notebook page no longer exists');
  const ink = await inkRepo.load(db(), { kind: 'notebook', pageId });
  return { page, ink };
}

/** A region of a page (page units) as a JPEG data URL, scaled up for small selections so handwriting stays legible. */
export async function renderRegion(pageId: ID, region: Anchor, maxSide = MAX_SIDE): Promise<string> {
  const { page, ink } = await loadPage(pageId);
  const k = Math.min(3, maxSide / Math.max(region.width, region.height));
  const tw = Math.max(1, Math.round(region.width * k));
  const th = Math.max(1, Math.round(region.height * k));
  const surface = Skia.Surface.Make(tw, th);
  if (!surface) throw new Error('Could not prepare the selection image');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('#FFFFFF'));
  canvas.save();
  canvas.scale(k, k);
  canvas.translate(-region.x, -region.y);
  drawPaper(canvas, page.template, page.width, page.height);
  const right = region.x + region.width;
  const bottom = region.y + region.height;
  drawStrokes(
    canvas,
    ink.strokes.filter((s) => s.bbox.maxX >= region.x && s.bbox.minX <= right && s.bbox.maxY >= region.y && s.bbox.minY <= bottom),
  );
  drawTexts(canvas, ink.texts);
  canvas.restore();
  surface.flush();
  return `data:image/jpeg;base64,${surface.makeImageSnapshot().encodeToBase64(ImageFormat.JPEG, 85)}`;
}

/** The whole page with a region outlined (for live checks: "the region marked as new"). */
export async function renderPageWithMark(pageId: ID, mark: Anchor | null, maxSide = MAX_SIDE): Promise<string> {
  const { page, ink } = await loadPage(pageId);
  const k = Math.min(1.6, maxSide / Math.max(page.width, page.height));
  const surface = Skia.Surface.Make(Math.max(1, Math.round(page.width * k)), Math.max(1, Math.round(page.height * k)));
  if (!surface) throw new Error('Could not prepare the page image');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('#FFFFFF'));
  canvas.save();
  canvas.scale(k, k);
  drawPaper(canvas, page.template, page.width, page.height);
  drawStrokes(canvas, ink.strokes);
  drawTexts(canvas, ink.texts);
  if (mark) {
    const paint = Skia.Paint();
    paint.setStyle(PaintStyle.Stroke);
    paint.setStrokeWidth(3 / k);
    paint.setColor(Skia.Color('#E0457B'));
    canvas.drawRect(Skia.XYWHRect(mark.x, mark.y, mark.width, mark.height), paint);
  }
  canvas.restore();
  surface.flush();
  return `data:image/jpeg;base64,${surface.makeImageSnapshot().encodeToBase64(ImageFormat.JPEG, 85)}`;
}
