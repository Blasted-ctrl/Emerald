import { BlendMode, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from '@pdfme/pdf-lib';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { db } from '@/database/client';
import type { DocumentSummary } from '@/database/repositories/documents';
import { inkRepo } from '@/database/repositories/ink';
import type { NotebookPage, NotebookSummary } from '@/database/repositories/notebooks';
import { documentUri } from '@/services/documents';

import { strokeOutline } from '../ink/outline';
import { PAPER_COLORS, paperGeometry } from '../ink/paper';
import { PAGE_WIDTH, type InkStroke, type TextElement } from '../ink/types';

/** A4 in PDF points. */
const A4_PT = { width: 595.28, height: 841.89 };

function color(hex: string) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * Same smoothing as on screen: quadratic curves through outline edge
 * midpoints. Page units grow downward but PDF space grows upward, and
 * @pdfme/pdf-lib's drawSvgPath does not flip (unlike the original pdf-lib),
 * so y is negated here; drawing at y = page top then lands on the page.
 */
export function outlineToSvg(outline: readonly number[]): string {
  const n = outline.length / 2;
  if (n < 3) return '';
  const f = (v: number) => (Math.round(v * 100) / 100).toString();
  const X = (i: number) => outline[(i % n) * 2]!;
  const Y = (i: number) => -outline[(i % n) * 2 + 1]!;
  let d = `M${f((X(0) + X(1)) / 2)} ${f((Y(0) + Y(1)) / 2)}`;
  for (let i = 1; i <= n; i++) {
    d += `Q${f(X(i))} ${f(Y(i))} ${f((X(i) + X(i + 1)) / 2)} ${f((Y(i) + Y(i + 1)) / 2)}`;
  }
  return `${d}Z`;
}

/** Standard PDF fonts only cover Latin-1; anything else is replaced so export never fails. */
export function toWinAnsi(text: string): string {
  return text.replace(/[^\n\x20-\x7E\xA0-\xFF]/g, '?');
}

type Box = { x: number; y: number; width: number; height: number };

function drawInk(page: PDFPage, strokes: readonly InkStroke[], box: Box, k: number) {
  for (const highlighter of [true, false]) {
    for (const s of strokes) {
      if ((s.tool === 'highlighter') !== highlighter) continue;
      const d = outlineToSvg(strokeOutline(s.points, { tool: s.tool, width: s.width }));
      if (!d) continue;
      page.drawSvgPath(d, {
        x: box.x,
        y: box.y + box.height,
        scale: k,
        color: color(s.color),
        opacity: s.opacity,
        borderWidth: 0,
        blendMode: highlighter ? BlendMode.Multiply : BlendMode.Normal,
      });
    }
  }
}

function drawTexts(page: PDFPage, texts: readonly TextElement[], font: PDFFont, box: Box, k: number) {
  for (const t of texts) {
    const size = t.fontSize * k;
    const lineHeight = t.fontSize * 1.3 * k;
    const maxWidth = t.width * k;
    let y = box.y + box.height - (t.y + t.fontSize * 0.95) * k;
    for (const paragraph of toWinAnsi(t.text).split('\n')) {
      let line = '';
      const flush = () => {
        page.drawText(line.trimEnd(), { x: box.x + t.x * k, y, size, font, color: color(t.color) });
        y -= lineHeight;
        line = '';
      };
      for (const word of paragraph.split(/(\s+)/)) {
        if (line && font.widthOfTextAtSize((line + word).trimEnd(), size) > maxWidth) flush();
        line += line ? word : word.trimStart();
      }
      flush();
    }
  }
}

function drawPaperLines(page: PDFPage, template: NotebookPage['template'], box: Box, k: number, heightUnits: number) {
  const g = paperGeometry(template, PAGE_WIDTH, heightUnits);
  const top = box.y + box.height;
  for (const l of g.lines) {
    page.drawLine({
      start: { x: box.x + l.x1 * k, y: top - l.y1 * k },
      end: { x: box.x + l.x2 * k, y: top - l.y2 * k },
      thickness: (l.weight === 'minor' ? 0.9 : 1.3) * k,
      color: color(l.weight === 'major' ? PAPER_COLORS.major : l.weight === 'accent' ? PAPER_COLORS.accent : PAPER_COLORS.minor),
    });
  }
  for (let i = 0; i < g.dots.length; i += 2) {
    page.drawCircle({ x: box.x + g.dots[i]! * k, y: top - g.dots[i + 1]! * k, size: 1.6 * k, color: color(PAPER_COLORS.dot) });
  }
}

function safeName(title: string): string {
  return title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Emerald export';
}

async function saveAndShare(bytes: Uint8Array, title: string): Promise<void> {
  const name = `${safeName(title)}.pdf`;
  if (Platform.OS === 'web') {
    const blob = new Blob([bytes as unknown as ArrayBuffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return;
  }
  const dir = new Directory(Paths.cache, 'exports');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, name);
  if (file.exists) file.delete();
  file.create();
  file.write(bytes);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: `Export ${title}`, UTI: 'com.adobe.pdf' });
  } else {
    throw new Error('Sharing is not available on this device');
  }
}

/** Exports a notebook as a vector PDF: paper lines, ink and text stay sharp at any zoom. */
export async function exportNotebookPdf(notebook: NotebookSummary, pages: readonly NotebookPage[]): Promise<void> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(notebook.title);
  pdf.setCreator('Emerald');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const p of pages) {
    const ink = await inkRepo.load(db(), { kind: 'notebook', pageId: p.id });
    const k = A4_PT.width / p.width;
    const box = { x: 0, y: 0, width: A4_PT.width, height: p.height * k };
    const page = pdf.addPage([box.width, box.height]);
    drawPaperLines(page, p.template, box, k, p.height);
    drawInk(page, ink.strokes, box, k);
    drawTexts(page, ink.texts, font, box, k);
  }
  await saveAndShare(await pdf.save(), notebook.title);
}

/**
 * Exports a PDF with annotations drawn on top of the original pages. The
 * original content stays vector and searchable; annotations are added as
 * vector paths. The stored original file is not modified.
 */
export async function exportAnnotatedPdf(doc: DocumentSummary): Promise<{ skippedRotated: number }> {
  const bytes = await new File(documentUri(doc)).bytes();
  const pdf = await PDFDocument.load(bytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages();
  let skippedRotated = 0;
  for (let i = 0; i < pages.length; i++) {
    const ink = await inkRepo.load(db(), { kind: 'pdf', documentId: doc.id, pageIndex: i });
    if (!ink.strokes.length && !ink.texts.length) continue;
    const page = pages[i]!;
    if (page.getRotation().angle % 360 !== 0) {
      skippedRotated++;
      continue;
    }
    const mb = page.getMediaBox();
    const box = { x: mb.x, y: mb.y, width: mb.width, height: mb.height };
    const k = box.width / PAGE_WIDTH;
    drawInk(page, ink.strokes, box, k);
    drawTexts(page, ink.texts, font, box, k);
  }
  await saveAndShare(await pdf.save(), `${doc.title} (annotated)`);
  return { skippedRotated };
}
