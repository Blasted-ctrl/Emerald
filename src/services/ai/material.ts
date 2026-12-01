import { ImageFormat, Skia, type SkImage } from '@shopify/react-native-skia';

import { db } from '@/database/client';
import { documentsRepo } from '@/database/repositories/documents';
import { inkRepo } from '@/database/repositories/ink';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { drawPaper, drawStrokes, drawTexts } from '@/features/ink/skia';
import type { InkStroke, PaperTemplate, TextElement } from '@/features/ink/types';
import { loadPageImage } from '@/services/documents';
import type { ID } from '@/types/models';

import type { ContentPart } from './client';

/**
 * Turns study material the user explicitly selected into request content.
 *
 * - PDF pages with extractable text are sent as text, each page wrapped in a
 *   marker naming the document and its real page number. Pages without text
 *   (scans) are sent as rendered images with the same marker.
 * - Notebook pages are rendered (paper, ink and typed text) to images.
 * - Photos are scaled down and re-encoded as JPEG.
 *
 * Page numbers come only from these markers, so answers can cite real pages
 * and the tutor is told never to cite pages it was not given.
 */

export type MaterialItem =
  | { kind: 'document'; documentId: ID; title: string; pages: number[] }
  | { kind: 'notebook'; notebookId: ID; title: string; pageIds: ID[]; pageNumbers: number[] }
  | { kind: 'image'; label: string; dataUrl: string };

export type MaterialSummary = {
  /** One line per item, for the "what will be sent" notice. */
  lines: string[];
  textPages: number;
  imagePages: number;
  images: number;
  /** Rough size in characters of the text, for warnings. */
  characters: number;
};

/** Maximum images per request (the server allows 20). */
export const MAX_IMAGES = 16;
/** Text beyond this many characters is cut, with a note, to keep requests reasonable. */
export const MAX_TEXT_CHARS = 180_000;

const IMAGE_MAX_SIDE = 1600;

/** Formats a list of 0-based page indexes as "pages 3–5, 9". */
export function describePages(indexes: number[]): string {
  const sorted = [...new Set(indexes)].sort((a, b) => a - b).map((i) => i + 1);
  if (!sorted.length) return 'no pages';
  const ranges: string[] = [];
  let start = sorted[0]!;
  let prev = start;
  for (const n of sorted.slice(1).concat([Number.NaN])) {
    if (n === prev + 1) {
      prev = n;
      continue;
    }
    ranges.push(start === prev ? String(start) : `${start}–${prev}`);
    start = n;
    prev = n;
  }
  return `${sorted.length === 1 ? 'page' : 'pages'} ${ranges.join(', ')}`;
}

/** Encodes a Skia image as a JPEG data URL, scaled so its longer side is at most `maxSide`. */
export function imageToDataUrl(image: SkImage, maxSide = IMAGE_MAX_SIDE, background = '#FFFFFF'): string {
  const w = image.width();
  const h = image.height();
  const k = Math.min(1, maxSide / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * k));
  const th = Math.max(1, Math.round(h * k));
  const surface = Skia.Surface.Make(tw, th);
  if (!surface) throw new Error('Could not prepare the image');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color(background));
  canvas.drawImageRect(image, Skia.XYWHRect(0, 0, w, h), Skia.XYWHRect(0, 0, tw, th), Skia.Paint());
  surface.flush();
  const b64 = surface.makeImageSnapshot().encodeToBase64(ImageFormat.JPEG, 82);
  return `data:image/jpeg;base64,${b64}`;
}

/** Renders one notebook page (paper, ink, text boxes) to a JPEG data URL. */
export async function renderNotebookPage(pageId: ID, opts: { maxSide?: number } = {}): Promise<string> {
  const pages = await notebooksRepo.listPagesById(db(), [pageId]);
  const page = pages[0];
  if (!page) throw new Error('That notebook page no longer exists');
  const ink = await inkRepo.load(db(), { kind: 'notebook', pageId });
  return renderInk(page.width, page.height, ink, { template: page.template, maxSide: opts.maxSide });
}

/** Renders strokes and text boxes on paper to a JPEG data URL (also used for handwritten answers). */
export function renderInk(
  width: number,
  height: number,
  ink: { strokes: readonly InkStroke[]; texts: readonly TextElement[] },
  opts: { template?: PaperTemplate; maxSide?: number } = {},
): string {
  const maxSide = opts.maxSide ?? IMAGE_MAX_SIDE;
  const k = Math.min(1.6, maxSide / Math.max(width, height));
  const tw = Math.max(1, Math.round(width * k));
  const th = Math.max(1, Math.round(height * k));
  const surface = Skia.Surface.Make(tw, th);
  if (!surface) throw new Error('Could not prepare the page image');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('#FFFFFF'));
  canvas.save();
  canvas.scale(k, k);
  if (opts.template) drawPaper(canvas, opts.template, width, height);
  drawStrokes(canvas, ink.strokes);
  drawTexts(canvas, ink.texts);
  canvas.restore();
  surface.flush();
  return `data:image/jpeg;base64,${surface.makeImageSnapshot().encodeToBase64(ImageFormat.JPEG, 85)}`;
}

/** Re-encodes a picked photo (any size) as a reasonably sized JPEG data URL. */
export async function photoToDataUrl(uri: string): Promise<string> {
  const data = await Skia.Data.fromURI(uri);
  const image = Skia.Image.MakeImageFromEncoded(data);
  if (!image) throw new Error('That image could not be read');
  return imageToDataUrl(image);
}

export function summarize(items: MaterialItem[]): string[] {
  return items.map((it) => {
    if (it.kind === 'document') return `${it.title}: ${describePages(it.pages)}`;
    if (it.kind === 'notebook') return `${it.title} (notebook): ${describePages(it.pageNumbers.map((n) => n - 1))} as images`;
    return `${it.label} (image)`;
  });
}

const marker = (title: string, page: number) => `[${title.replace(/[[\]]/g, '')}, page ${page}]`;

/**
 * Builds the content parts for the selected material. Text pages come first
 * as one text part; images follow, each preceded by its marker.
 */
export async function buildMaterial(items: MaterialItem[], onProgress?: (label: string) => void): Promise<{ parts: ContentPart[]; summary: MaterialSummary }> {
  const textBlocks: string[] = [];
  const imageParts: ContentPart[] = [];
  let textPages = 0;
  let imagePages = 0;
  let images = 0;
  let chars = 0;
  let truncated = false;

  const pushImage = (label: string, dataUrl: string) => {
    if (imageParts.length / 2 >= MAX_IMAGES) throw new Error(`Select at most ${MAX_IMAGES} images or scanned pages per request.`);
    imageParts.push({ type: 'text', text: label }, { type: 'image', dataUrl });
  };

  for (const item of items) {
    if (item.kind === 'document') {
      const doc = await documentsRepo.get(db(), item.documentId);
      if (!doc) continue;
      const text = await documentsRepo.getPageText(db(), doc.id);
      for (const index of [...new Set(item.pages)].sort((a, b) => a - b)) {
        if (index < 0 || index >= doc.pageCount) continue;
        const pageText = (text.get(index) ?? '').trim();
        const label = marker(doc.title, index + 1);
        if (pageText.length >= 40) {
          if (chars + pageText.length > MAX_TEXT_CHARS) {
            truncated = true;
            continue;
          }
          textBlocks.push(`${label}\n${pageText}`);
          chars += pageText.length;
          textPages++;
        } else {
          onProgress?.(`Rendering ${doc.title} page ${index + 1}`);
          const image = await loadPageImage(doc, index, 1400);
          if (!image) throw new Error(`Page ${index + 1} of ${doc.title} could not be rendered`);
          pushImage(`${label} (scanned page, sent as an image)`, imageToDataUrl(image));
          imagePages++;
        }
      }
    } else if (item.kind === 'notebook') {
      for (const [i, pageId] of item.pageIds.entries()) {
        onProgress?.(`Rendering ${item.title} page ${item.pageNumbers[i]}`);
        pushImage(`${marker(item.title, item.pageNumbers[i] ?? i + 1)} (handwritten notebook page)`, await renderNotebookPage(pageId));
        imagePages++;
      }
    } else {
      pushImage(`[Image: ${item.label}]`, item.dataUrl);
      images++;
    }
  }

  const parts: ContentPart[] = [];
  if (textBlocks.length) {
    parts.push({
      type: 'text',
      text: `Study material selected by the student:\n\n${textBlocks.join('\n\n')}${truncated ? '\n\n[Some selected pages were left out because the selection was too long.]' : ''}`,
    });
  }
  parts.push(...imageParts);
  return { parts, summary: { lines: summarize(items), textPages, imagePages, images, characters: chars } };
}

/** Shared rule for every prompt that receives material. */
export const CITATION_RULES = `Material is labelled with markers like [Title, page N]. When you refer to the material, cite only those markers, for example (Title, p. N). Never invent page numbers, titles or quotes. If the material does not contain the answer, say so and answer from general knowledge, clearly marked as not from their material.`;
