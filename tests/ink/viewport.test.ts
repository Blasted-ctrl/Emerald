import {
  clampTranslation,
  layoutPages,
  nearestPage,
  PAGE_GAP,
  pageAtY,
  visibleRange,
} from '@/features/ink/surface/viewport';

describe('paged viewport', () => {
  const layout = layoutPages([
    { width: 1000, height: 1414 },
    { width: 1000, height: 700 },
    { width: 1000, height: 1414 },
  ]);

  it('stacks pages with gaps', () => {
    expect(layout.offsets).toEqual([0, 1414 + PAGE_GAP, 1414 + PAGE_GAP + 700 + PAGE_GAP]);
    expect(layout.total).toBe(1414 * 2 + 700 + PAGE_GAP * 2);
  });

  it('finds the page under a point and reports gaps', () => {
    expect(pageAtY(layout.offsets, layout.heights, 10)).toBe(0);
    expect(pageAtY(layout.offsets, layout.heights, 1414 + PAGE_GAP + 5)).toBe(1);
    expect(pageAtY(layout.offsets, layout.heights, 1414 + 5)).toBe(-1);
    expect(nearestPage(layout.offsets, layout.heights, 1414 + 5)).toBe(0);
  });

  it('centres small content and clamps large content', () => {
    expect(clampTranslation(500, 400, 1000, 20)).toBe(300);
    expect(clampTranslation(100, 3000, 1000, 20)).toBe(20);
    expect(clampTranslation(-5000, 3000, 1000, 20)).toBe(1000 - 3000 - 20);
  });

  it('computes the visible page range with overscan', () => {
    // Scale 0.5: viewport of 800 points shows 1600 units from the top.
    expect(visibleRange(layout.offsets, layout.heights, 0, 0.5, 800)).toEqual([0, 2]);
    // Scrolled to the last page.
    const ty = -layout.offsets[2]! * 0.5;
    expect(visibleRange(layout.offsets, layout.heights, ty, 0.5, 400)).toEqual([1, 2]);
  });
});
