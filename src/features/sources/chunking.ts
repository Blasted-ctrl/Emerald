import { hashParts, hashText } from './hash';

/**
 * Splits page text into retrieval passages ("chunks").
 *
 * Rules, chosen so that every passage can be cited and opened:
 * - A chunk never crosses a page: its page is its citation.
 * - Chunks follow structure: a new paragraph or a heading starts a new chunk
 *   once the current one is big enough, sentences are kept whole, and only a
 *   sentence longer than the hard limit is cut (at a space).
 * - Neighbouring chunks on a page overlap by up to one or two sentences, so
 *   an idea split across the boundary is still found whole in one of them.
 * - Each chunk records its character range in the normalised page text
 *   (provenance), the heading it falls under, and a hash of its text, which
 *   lets the indexer keep embeddings of chunks that did not change.
 */

export type PageText = {
  /** 0-based page index in the document or notebook. */
  pageIndex: number;
  /** Notebook page id (null for PDF pages). */
  pageId?: string | null;
  text: string;
  /** Where the text came from: 'pdf-text', 'typed-notes', 'ai-transcript'. */
  origin: string;
};

export type Chunk = {
  ordinal: number;
  pageIndex: number;
  pageId: string | null;
  heading: string | null;
  text: string;
  charStart: number;
  charEnd: number;
  tokens: number;
  origin: string;
  hash: string;
};

export const CHUNKING = {
  targetChars: 1000,
  maxChars: 1600,
  minChars: 240,
  overlapChars: 180,
} as const;

/** About four characters per token: rough, but the same rule the server uses. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Cleans extracted text without changing its meaning; chunk offsets refer to this form. */
export function normalizePageText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/­/g, '')
    .replace(/([A-Za-z])-\n([a-z])/g, '$1$2')
    .replace(/[ \t\f\v ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

type Unit = { start: number; end: number; paragraphStart: boolean; heading: boolean };

const NUMBERED_HEADING = /^(?:\d+(?:\.\d+)*\.?|[IVXLC]+\.|(?:chapter|section|lecture|part|unit|week|topic)\b)/i;

/** A short single line that reads like a title rather than a sentence. */
export function looksLikeHeading(line: string): boolean {
  const t = line.trim();
  if (t.length < 3 || t.length > 80 || t.includes('\n')) return false;
  if (/[.,;]$/.test(t)) return false;
  if (NUMBERED_HEADING.test(t)) return /[A-Za-z]/.test(t);
  const words = t.split(/\s+/).filter((w) => /[A-Za-z]/.test(w));
  if (!words.length || words.length > 10) return false;
  if (t === t.toUpperCase() && /[A-Z]/.test(t)) return true;
  const small = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'for', 'to', 'with', 'vs', 'via']);
  const capitalised = words.filter((w) => /^[A-Z0-9]/.test(w) || small.has(w.toLowerCase())).length;
  return words.length >= 2 && capitalised === words.length;
}

/** Sentence boundaries inside [start, end): after . ! ? (and closing quotes) followed by space and a capital, digit or bracket. */
function sentenceUnits(text: string, start: number, end: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const re = /[.!?]["')\]]*\s+/g;
  re.lastIndex = start;
  let from = start;
  for (let m = re.exec(text); m && m.index < end; m = re.exec(text)) {
    const after = m.index + m[0].length;
    if (after >= end) break;
    const next = text[after] ?? '';
    // "e.g. this" or "3.14" are not boundaries; a capital, digit or bracket starts a sentence.
    if (!/[A-Z0-9([Α-Ω"'$\\]/.test(next)) continue;
    const prev = text.slice(Math.max(from, m.index - 5), m.index + 1);
    if (/\b(?:e\.g|i\.e|cf|vs|etc|Fig|Eq|No|Dr|Prof)\.$/i.test(prev)) continue;
    out.push({ start: from, end: m.index + m[0].trimEnd().length });
    from = after;
  }
  if (from < end) out.push({ start: from, end });
  return out;
}

/** Cuts a range that is longer than `max` at spaces. */
function hardSplit(text: string, start: number, end: number, max: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let from = start;
  while (end - from > max) {
    let cut = text.lastIndexOf(' ', from + max);
    if (cut <= from + max / 2) cut = from + max;
    out.push({ start: from, end: cut });
    from = cut;
    while (from < end && /\s/.test(text[from]!)) from++;
  }
  if (from < end) out.push({ start: from, end });
  return out;
}

function unitsOf(text: string, maxChars: number): Unit[] {
  const units: Unit[] = [];
  const paragraph = /\n\s*\n/g;
  let pStart = 0;
  const ranges: [number, number][] = [];
  for (let m = paragraph.exec(text); m; m = paragraph.exec(text)) {
    ranges.push([pStart, m.index]);
    pStart = m.index + m[0].length;
  }
  ranges.push([pStart, text.length]);
  for (const [ps, pe] of ranges) {
    if (pe <= ps) continue;
    // A paragraph whose first line looks like a title gets that line as its own heading unit.
    const firstBreak = text.indexOf('\n', ps);
    const firstLineEnd = firstBreak >= 0 && firstBreak < pe ? firstBreak : pe;
    let bodyStart = ps;
    let first = true;
    if (looksLikeHeading(text.slice(ps, firstLineEnd))) {
      units.push({ start: ps, end: firstLineEnd, paragraphStart: true, heading: true });
      bodyStart = firstLineEnd + 1;
      first = false;
    }
    if (bodyStart >= pe) continue;
    for (const s of sentenceUnits(text, bodyStart, pe)) {
      for (const piece of hardSplit(text, s.start, s.end, maxChars)) {
        units.push({ start: piece.start, end: piece.end, paragraphStart: first, heading: false });
        first = false;
      }
    }
  }
  return units;
}

/**
 * Chunks the pages of one source, in page order. The heading in force at the
 * end of a page carries over to the next page (sections span pages).
 */
export function chunkPages(pages: readonly PageText[], options: Partial<Record<keyof typeof CHUNKING, number>> = {}): Chunk[] {
  const cfg = { ...CHUNKING, ...options };
  const chunks: Chunk[] = [];
  let heading: string | null = null;
  const sorted = [...pages].sort((a, b) => a.pageIndex - b.pageIndex);

  for (const page of sorted) {
    const text = normalizePageText(page.text);
    if (!text) continue;
    const units = unitsOf(text, cfg.maxChars);
    const pageChunks: { start: number; end: number; heading: string | null }[] = [];
    let current: Unit[] = [];
    let fresh = 0; // units in `current` that are not overlap from the previous chunk
    let currentHeading = heading;

    const size = (list: Unit[]) => (list.length ? list[list.length - 1]!.end - list[0]!.start : 0);
    const flush = () => {
      if (!current.length || fresh === 0) return;
      pageChunks.push({ start: current[0]!.start, end: current[current.length - 1]!.end, heading: currentHeading });
      // Carry the last sentence(s) over as overlap, never a heading and never the whole chunk.
      let k = current.length - 1;
      let acc = 0;
      while (k > 0 && !current[k]!.heading && acc + (current[k]!.end - current[k]!.start) <= cfg.overlapChars) {
        acc += current[k]!.end - current[k]!.start;
        k--;
      }
      current = current.slice(k + 1);
      fresh = 0;
    };

    for (const unit of units) {
      const len = unit.end - unit.start;
      const now = size(current);
      if (unit.heading) flush();
      else if (fresh > 0 && unit.paragraphStart && now >= cfg.minChars) flush();
      else if (fresh > 0 && now + len > cfg.targetChars && !(now < cfg.minChars && now + len <= cfg.maxChars)) flush();
      if (unit.heading) {
        heading = text.slice(unit.start, unit.end).trim();
        currentHeading = heading;
        // Overlap never runs into a new section.
        current = [];
      } else if (fresh === 0) {
        currentHeading = heading;
      }
      current.push(unit);
      fresh++;
    }
    flush();

    // A small last piece joins the previous chunk when it fits.
    if (pageChunks.length >= 2) {
      const last = pageChunks[pageChunks.length - 1]!;
      const prev = pageChunks[pageChunks.length - 2]!;
      if (last.end - last.start < cfg.minChars && last.end - prev.start <= cfg.maxChars && last.heading === prev.heading) {
        prev.end = last.end;
        pageChunks.pop();
      }
    }

    for (const c of pageChunks) {
      const body = text.slice(c.start, c.end).trim();
      if (!body) continue;
      chunks.push({
        ordinal: chunks.length,
        pageIndex: page.pageIndex,
        pageId: page.pageId ?? null,
        heading: c.heading,
        text: body,
        charStart: c.start,
        charEnd: c.end,
        tokens: estimateTokens(body),
        origin: page.origin,
        hash: hashText(body),
      });
    }
  }
  return chunks;
}

/** Hash of everything that was indexed: equal hashes mean nothing to re-index. */
export function contentHashOf(pages: readonly PageText[]): string {
  return hashParts(
    [...pages]
      .sort((a, b) => a.pageIndex - b.pageIndex)
      .map((p) => `${p.pageIndex}|${p.origin}|${normalizePageText(p.text)}`),
  );
}
