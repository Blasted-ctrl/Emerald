/**
 * @jest-environment node
 */
import { CHUNKING, chunkPages, contentHashOf, estimateTokens, looksLikeHeading, normalizePageText } from '@/features/sources/chunking';
import { hashText } from '@/features/sources/hash';

const sentence = (i: number) => `Sentence number ${i} explains one idea about Laplace transforms in plain words.`;
const paragraph = (from: number, n: number) => Array.from({ length: n }, (_, k) => sentence(from + k)).join(' ');

describe('normalizePageText', () => {
  it('joins words hyphenated across lines and collapses spaces but keeps paragraphs', () => {
    expect(normalizePageText('trans-\nform  of   f(t)\r\n\r\n\r\nNext')).toBe('transform of f(t)\n\nNext');
  });
});

describe('looksLikeHeading', () => {
  it('accepts numbered and title-case lines, rejects sentences', () => {
    expect(looksLikeHeading('2.3 Convolution theorem')).toBe(true);
    expect(looksLikeHeading('LAPLACE TRANSFORMS')).toBe(true);
    expect(looksLikeHeading('Properties of the Transform')).toBe(true);
    expect(looksLikeHeading('The transform is linear.')).toBe(false);
    expect(looksLikeHeading('this is just a lower case line')).toBe(false);
  });
});

describe('chunkPages', () => {
  it('never crosses a page and records the page of every chunk', () => {
    const chunks = chunkPages([
      { pageIndex: 0, text: paragraph(0, 30), origin: 'pdf-text' },
      { pageIndex: 1, text: paragraph(100, 30), origin: 'pdf-text' },
    ]);
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) {
      expect([0, 1]).toContain(c.pageIndex);
      const pageText = normalizePageText(c.pageIndex === 0 ? paragraph(0, 30) : paragraph(100, 30));
      // Provenance: the range points at the chunk's text on its page.
      expect(pageText.slice(c.charStart, c.charEnd).trim()).toBe(c.text);
    }
    expect(chunks.map((c) => c.ordinal)).toEqual(chunks.map((_, i) => i));
  });

  it('keeps sentences whole and stays under the hard limit', () => {
    const chunks = chunkPages([{ pageIndex: 0, text: paragraph(0, 60), origin: 'pdf-text' }]);
    for (const c of chunks) {
      expect(c.text.length).toBeLessThanOrEqual(CHUNKING.maxChars);
      expect(c.text.startsWith('Sentence number')).toBe(true);
      expect(c.text.endsWith('plain words.')).toBe(true);
    }
  });

  it('overlaps neighbouring chunks by at most the overlap allowance', () => {
    const chunks = chunkPages([{ pageIndex: 0, text: paragraph(0, 60), origin: 'pdf-text' }]);
    for (let i = 1; i < chunks.length; i++) {
      const overlap = chunks[i - 1]!.charEnd - chunks[i]!.charStart;
      expect(overlap).toBeGreaterThan(0);
      expect(overlap).toBeLessThanOrEqual(CHUNKING.overlapChars);
    }
  });

  it('starts a new chunk at a heading and carries the heading across pages', () => {
    const page0 = `${paragraph(0, 6)}\n\n3.1 Convolution theorem\n${paragraph(10, 4)}`;
    const page1 = paragraph(20, 3);
    const chunks = chunkPages([
      { pageIndex: 0, text: page0, origin: 'pdf-text' },
      { pageIndex: 1, text: page1, origin: 'pdf-text' },
    ]);
    const conv = chunks.find((c) => c.text.startsWith('3.1 Convolution theorem'));
    expect(conv?.heading).toBe('3.1 Convolution theorem');
    expect(chunks[0]!.heading).toBeNull();
    expect(chunks.find((c) => c.pageIndex === 1)?.heading).toBe('3.1 Convolution theorem');
  });

  it('cuts a sentence longer than the limit at spaces', () => {
    const long = Array.from({ length: 500 }, (_, i) => `word${i}`).join(' ');
    const chunks = chunkPages([{ pageIndex: 0, text: long, origin: 'typed-notes' }]);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.text.length).toBeLessThanOrEqual(CHUNKING.maxChars);
      expect(c.text).not.toMatch(/^\s|\s$/);
    }
  });

  it('does not split at abbreviations or decimals', () => {
    const text = 'Use e.g. the value 3.14 here. Then continue with the next step of the method.';
    const chunks = chunkPages([{ pageIndex: 0, text, origin: 'typed-notes' }], { targetChars: 20, minChars: 1, overlapChars: 0 });
    expect(chunks.map((c) => c.text)).toEqual(['Use e.g. the value 3.14 here.', 'Then continue with the next step of the method.']);
  });

  it('keeps short notes as one chunk and skips empty pages', () => {
    const chunks = chunkPages([
      { pageIndex: 0, text: '   ', origin: 'typed-notes' },
      { pageIndex: 3, pageId: 'p4', text: 'Remember: s-shift theorem', origin: 'typed-notes' },
    ]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ pageIndex: 3, pageId: 'p4', origin: 'typed-notes', tokens: estimateTokens('Remember: s-shift theorem') });
    expect(chunks[0]!.hash).toBe(hashText(chunks[0]!.text));
  });

  it('content hash changes with the text and not with page order in the input', () => {
    const a = [
      { pageIndex: 0, text: 'one', origin: 'pdf-text' },
      { pageIndex: 1, text: 'two', origin: 'pdf-text' },
    ];
    expect(contentHashOf(a)).toBe(contentHashOf([...a].reverse()));
    expect(contentHashOf(a)).not.toBe(contentHashOf([a[0]!, { ...a[1]!, text: 'two!' }]));
  });
});
