/**
 * @jest-environment node
 */
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from '@pdfme/pdf-lib';

import { outlineToSvg, toWinAnsi } from '@/features/export/pdfExport';
import { strokeOutline } from '@/features/ink/outline';

jest.mock('expo-file-system', () => ({}));
jest.mock('expo-sharing', () => ({}));
jest.mock('@/database/client', () => ({ db: () => null }));
jest.mock('@/services/documents', () => ({ documentUri: () => '' }));

const latin1 = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');

type M = [number, number, number, number, number, number];
const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];

/** Applies the content stream's `cm` matrices to its first `m` point: where does ink land on the page? */
function firstPointOnPage(stream: string): { x: number; y: number } {
  let ctm: M = [1, 0, 0, 1, 0, 0];
  for (const line of stream.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts[parts.length - 1] === 'cm') ctm = mul(parts.slice(0, 6).map(Number) as M, ctm);
    if (parts[parts.length - 1] === 'm') {
      const [x, y] = parts.slice(0, 2).map(Number) as [number, number];
      return { x: ctm[0] * x + ctm[2] * y + ctm[4], y: ctm[1] * x + ctm[3] * y + ctm[5] };
    }
  }
  throw new Error('no path in stream');
}

describe('pdf export helpers', () => {
  it('turns an outline into a closed SVG path', () => {
    const d = outlineToSvg(strokeOutline([0, 0, 0.5, 50, 10, 0.5, 100, 0, 0.5], { tool: 'pen', width: 4 }));
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    expect(d).toContain('Q');
    expect(outlineToSvg([1, 2])).toBe('');
  });

  it('replaces characters the standard fonts cannot encode', () => {
    expect(toWinAnsi('∫ f(x) dx = café ✓\nok')).toBe('? f(x) dx = café ?\nok');
  });

  it('places ink where it was written on the page (top-left origin, y down)', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([595.28, 841.89]);
    const k = 595.28 / 1000;
    // A short stroke near the top-left of the page, in page units.
    const d = outlineToSvg(strokeOutline([100, 100, 1, 110, 100, 1], { tool: 'pen', width: 4 }));
    page.drawSvgPath(d, { x: 0, y: 841.89, scale: k, borderWidth: 0 });
    const reloaded = await PDFDocument.load(await pdf.save());
    const contents = reloaded.getPages()[0]!.node.Contents()!;
    const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
    const text = refs
      .map((r) => reloaded.context.lookup(r as never))
      .map((s) => latin1(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : new Uint8Array()))
      .join('\n');
    const p = firstPointOnPage(text);
    // Page units (≈100, ≈100) → PDF points near the top-left: x ≈ 60, y ≈ 842 - 60.
    expect(p.x).toBeGreaterThan(50);
    expect(p.x).toBeLessThan(75);
    expect(p.y).toBeGreaterThan(841.89 - 75);
    expect(p.y).toBeLessThan(841.89 - 50);
  });
});
