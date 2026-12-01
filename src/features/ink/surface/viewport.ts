/**
 * Viewport math for the paged ink surface. Pages are stacked vertically in
 * "document space" (page units); the viewport maps document space to screen
 * points with a uniform scale and a translation. All functions are worklets.
 */

export const PAGE_GAP = 28;
export const DOC_MARGIN = 24;
export const MIN_ZOOM_FACTOR = 0.5;
export const MAX_ZOOM_FACTOR = 6;

export type PageLayout = { offsets: number[]; heights: number[]; width: number; total: number };

export function layoutPages(sizes: readonly { width: number; height: number }[]): PageLayout {
  const offsets: number[] = [];
  const heights: number[] = [];
  let y = 0;
  let width = 0;
  for (const s of sizes) {
    offsets.push(y);
    heights.push(s.height);
    width = Math.max(width, s.width);
    y += s.height + PAGE_GAP;
  }
  return { offsets, heights, width, total: Math.max(0, y - PAGE_GAP) };
}

/** Index of the page containing document-space y, or -1 between/outside pages. */
export function pageAtY(offsets: readonly number[], heights: readonly number[], y: number): number {
  'worklet';
  let lo = 0;
  let hi = offsets.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const top = offsets[mid]!;
    if (y < top) hi = mid - 1;
    else if (y > top + heights[mid]!) lo = mid + 1;
    else return mid;
  }
  return -1;
}

/** Nearest page to document-space y (used for scrolling and current page). */
export function nearestPage(offsets: readonly number[], heights: readonly number[], y: number): number {
  'worklet';
  if (!offsets.length) return 0;
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < offsets.length; i++) {
    const top = offsets[i]!;
    const bottom = top + heights[i]!;
    const d = y < top ? top - y : y > bottom ? y - bottom : 0;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

/** Keeps content reachable: centres it when smaller than the view, otherwise clamps. */
export function clampTranslation(
  t: number,
  contentSize: number,
  viewSize: number,
  margin: number,
): number {
  'worklet';
  if (contentSize + margin * 2 <= viewSize) return (viewSize - contentSize) / 2;
  const min = viewSize - contentSize - margin;
  const max = margin;
  return Math.min(max, Math.max(min, t));
}

export function fitWidthScale(viewWidth: number, docWidth: number): number {
  'worklet';
  return Math.max(0.05, (viewWidth - DOC_MARGIN * 2) / docWidth);
}

/** First and last page overlapping the viewport, with a page of overscan each side. */
export function visibleRange(
  offsets: readonly number[],
  heights: readonly number[],
  ty: number,
  scale: number,
  viewHeight: number,
): [number, number] {
  'worklet';
  if (!offsets.length) return [0, -1];
  const top = -ty / scale;
  const bottom = (viewHeight - ty) / scale;
  let first = -1;
  let last = -1;
  for (let i = 0; i < offsets.length; i++) {
    const a = offsets[i]!;
    const b = a + heights[i]!;
    if (b >= top && a <= bottom) {
      if (first === -1) first = i;
      last = i;
    }
  }
  if (first === -1) {
    const n = nearestPage(offsets, heights, (top + bottom) / 2);
    return [n, n];
  }
  return [Math.max(0, first - 1), Math.min(offsets.length - 1, last + 1)];
}
