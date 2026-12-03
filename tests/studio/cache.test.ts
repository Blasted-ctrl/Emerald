/**
 * @jest-environment node
 */
import { canonicalInputs, freshness, hashString, inputsHash, stableStringify, storableSources, type StudioInputs } from '@/features/studio/cache';
import { DEFAULT_SETTINGS, normalizeSettings } from '@/features/studio/settings';

const doc = (pages: number[], title = 'Signals') => ({ kind: 'document' as const, documentId: 'd1', title, pages });
const nb = (pageIds: string[], pageNumbers: number[]) => ({ kind: 'notebook' as const, notebookId: 'n1', title: 'Lecture notes', pageIds, pageNumbers });

const base: StudioInputs = { kind: 'guide', topic: 'Fourier series', settings: DEFAULT_SETTINGS, sources: [doc([2, 0, 1])], conceptId: null };

describe('hashString (64-bit FNV-1a)', () => {
  it('matches the published test vectors', () => {
    expect(hashString('')).toBe('cbf29ce484222325');
    expect(hashString('a')).toBe('af63dc4c8601ec8c');
    expect(hashString('foobar')).toBe('85944171f73967e8');
  });

  it('is always 16 hex characters', () => {
    for (const s of ['x', 'longer text with ümlauts and ∫ symbols', JSON.stringify({ a: [1, 2, 3] })]) expect(hashString(s)).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('stableStringify', () => {
  it('ignores key order and undefined fields', () => {
    expect(stableStringify({ b: 1, a: { d: [1, { z: 1, y: 2 }], c: null } })).toBe(stableStringify({ a: { c: null, d: [1, { y: 2, z: 1 }] }, b: 1, e: undefined }));
  });

  it('keeps array order', () => {
    expect(stableStringify([1, 2])).not.toBe(stableStringify([2, 1]));
  });
});

describe('storableSources', () => {
  it('drops photos and empty selections, sorts and de-duplicates pages', () => {
    const out = storableSources([
      doc([3, 1, 1, -1, 2.5]),
      { kind: 'image', label: 'Photo', dataUrl: 'data:image/jpeg;base64,xx' },
      doc([]),
      nb(['p2', 'p1', 'p2'], [2, 1, 2]),
    ]);
    expect(out).toEqual([doc([1, 3]), nb(['p1', 'p2'], [1, 2])]);
  });
});

describe('inputsHash', () => {
  const h = (patch: Partial<StudioInputs>, versions?: Map<string, number>) => inputsHash({ ...base, ...patch }, versions);

  it('is the same for the same request written differently', () => {
    expect(h({})).toBe(h({ topic: '  fourier   SERIES ', sources: [doc([0, 1, 2, 2])] }));
    expect(h({ settings: normalizeSettings({ ...DEFAULT_SETTINGS, priorKnowledge: '  ' }) })).toBe(h({}));
  });

  it('changes with the kind, topic, settings, sources or concept', () => {
    const reference = h({});
    expect(h({ kind: 'faq' })).not.toBe(reference);
    expect(h({ topic: 'Fourier transform' })).not.toBe(reference);
    expect(h({ settings: { ...DEFAULT_SETTINGS, difficulty: 'advanced' } })).not.toBe(reference);
    expect(h({ sources: [doc([0, 1])] })).not.toBe(reference);
    expect(h({ conceptId: 'c1' })).not.toBe(reference);
  });

  it('ignores settings that do not apply to the kind', () => {
    expect(h({ settings: { ...DEFAULT_SETTINGS, audioStyle: 'discussion' } })).toBe(h({}));
    const audio = { kind: 'audio' as const };
    expect(h({ ...audio, settings: { ...DEFAULT_SETTINGS, audioStyle: 'discussion' } })).not.toBe(h(audio));
  });

  it('does not depend on the order of sources', () => {
    const a = h({ sources: [doc([1]), nb(['p1'], [1])] });
    const b = h({ sources: [nb(['p1'], [1]), doc([1])] });
    expect(a).toBe(b);
  });

  it('changes when a notebook page it used is edited', () => {
    const sources = [nb(['p1', 'p2'], [1, 2])];
    const before = h({ sources }, new Map([['p1', 100], ['p2', 200]]));
    expect(h({ sources }, new Map([['p1', 100], ['p2', 200]]))).toBe(before);
    expect(h({ sources }, new Map([['p1', 100], ['p2', 201]]))).not.toBe(before);
  });

  it('keeps the canonical form readable (topic lower-cased, pages as page id@version)', () => {
    const c = canonicalInputs({ ...base, sources: [nb(['p1'], [4])] }, new Map([['p1', 7]]));
    expect(c).toMatchObject({ kind: 'guide', topic: 'fourier series', concept: null, sources: [{ n: 'n1', p: ['p1@7'] }] });
  });
});

describe('freshness', () => {
  const stored = { inputsHash: 'abc', promptVersion: '1.0.0' };
  it('is fresh when hash and prompt version match', () => {
    expect(freshness(stored, { inputsHash: 'abc', promptVersion: '1.0.0' }).state).toBe('fresh');
  });
  it('reports deleted sources first, then changed sources, then an older prompt', () => {
    expect(freshness(stored, { inputsHash: 'xyz', promptVersion: '2.0.0', missingSources: 2 }).state).toBe('missing');
    expect(freshness(stored, { inputsHash: 'xyz', promptVersion: '2.0.0' }).state).toBe('sources');
    expect(freshness(stored, { inputsHash: 'abc', promptVersion: '1.1.0' }).state).toBe('prompt');
  });
});
