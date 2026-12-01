/**
 * @jest-environment node
 */
import { formatPageRanges, parsePageRanges } from '@/features/material/pages';

jest.mock('@shopify/react-native-skia', () => ({}));
jest.mock('@/database/client', () => ({ db: () => null }));
jest.mock('@/services/documents', () => ({}));

// eslint-disable-next-line import/first
import { describePages, summarize } from '@/services/ai/material';

describe('page ranges', () => {
  it('parses lists and ranges into sorted 0-based indexes', () => {
    expect(parsePageRanges('1-3, 7', 10)).toEqual([0, 1, 2, 6]);
    expect(parsePageRanges('9–7 2', 10)).toEqual([1, 6, 7, 8]);
    expect(parsePageRanges('', 10)).toEqual([]);
  });

  it('rejects pages outside the document and junk', () => {
    expect(parsePageRanges('0', 10)).toBeNull();
    expect(parsePageRanges('11', 10)).toBeNull();
    expect(parsePageRanges('a-b', 10)).toBeNull();
  });

  it('formats indexes back to compact ranges', () => {
    expect(formatPageRanges([0, 1, 2, 6, 8, 9])).toBe('1-3, 7, 9-10');
    expect(parsePageRanges(formatPageRanges([4, 5, 11]), 20)).toEqual([4, 5, 11]);
  });
});

describe('material summary', () => {
  it('describes exactly what will be sent', () => {
    expect(describePages([2, 3, 4, 8])).toBe('pages 3–5, 9');
    expect(describePages([0])).toBe('page 1');
    expect(
      summarize([
        { kind: 'document', documentId: 'd', title: 'Lecture 4', pages: [0, 1] },
        { kind: 'notebook', notebookId: 'n', title: 'Calc notes', pageIds: ['p'], pageNumbers: [3] },
        { kind: 'image', label: 'Whiteboard', dataUrl: 'data:image/jpeg;base64,AA' },
      ]),
    ).toEqual(['Lecture 4: pages 1–2', 'Calc notes (notebook): page 3 as images', 'Whiteboard (image)']);
  });
});
