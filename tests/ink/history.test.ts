import { applyInk, applyText, flatten, History, invert } from '@/features/ink/surface/history';
import type { InkStroke, TextElement } from '@/features/ink/types';

const s = (id: string, z: number, x = 0): InkStroke => ({
  id,
  tool: 'pen',
  color: '#000',
  width: 2,
  opacity: 1,
  points: [x, 0, 0.5],
  bbox: { minX: x, minY: 0, maxX: x, maxY: 0 },
  z,
  createdAt: z,
});

describe('history', () => {
  it('applies add, remove and in-place update', () => {
    const base = [s('a', 1), s('b', 2)];
    expect(applyInk(base, [], [s('c', 3)]).map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(applyInk(base, [s('a', 1)], []).map((x) => x.id)).toEqual(['b']);
    const moved = applyInk(base, [s('a', 1)], [s('a', 1, 50)]);
    expect(moved.map((x) => x.id)).toEqual(['a', 'b']);
    expect(moved[0]!.points[0]).toBe(50);
  });

  it('undo inverts and redo reapplies; a new action clears redo', () => {
    const h = new History();
    const op = { kind: 'ink' as const, pageKey: 'p', removed: [], added: [s('a', 1)] };
    h.push(op);
    expect(h.canUndo).toBe(true);
    const undo = h.undo()!;
    expect(undo).toEqual(invert(op));
    expect(h.canRedo).toBe(true);
    expect(h.redo()).toEqual(op);
    h.undo();
    h.push({ kind: 'ink', pageKey: 'p', removed: [], added: [s('b', 2)] });
    expect(h.canRedo).toBe(false);
  });

  it('inverts batches in reverse order', () => {
    const a = { kind: 'ink' as const, pageKey: 'p', removed: [], added: [s('a', 1)] };
    const b = { kind: 'ink' as const, pageKey: 'p', removed: [s('a', 1)], added: [s('a', 1, 9)] };
    const inv = invert({ kind: 'batch', ops: [a, b] });
    expect(flatten(inv)).toEqual([invert(b), invert(a)]);
  });

  it('ignores empty ink ops', () => {
    const h = new History();
    h.push({ kind: 'ink', pageKey: 'p', removed: [], added: [] });
    expect(h.canUndo).toBe(false);
  });

  it('applies text create, edit and delete', () => {
    const t = (text: string): TextElement => ({ id: 't', kind: 'text', x: 0, y: 0, width: 10, text, fontSize: 10, color: '#000', z: 0 });
    let texts = applyText([], null, t('a'));
    texts = applyText(texts, t('a'), t('b'));
    expect(texts).toEqual([t('b')]);
    expect(applyText(texts, t('b'), null)).toEqual([]);
  });
});
