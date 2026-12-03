import type { Hotspot } from '@/features/ink/surface/InkSurface';

/**
 * Where embedded block cards sit on a page, in page units (a page is about
 * 1000 wide). Pure so it can be tested; the editor and the repository use it.
 */
export const EMBED_WIDTH = 340;
export const EMBED_HEIGHT = 92;
export const EMBED_MARGIN = 40;
const GAP = 16;

export type Box = { x: number; y: number; width: number; height: number };

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export function clampToPage(box: Box, pageWidth: number, pageHeight: number): Box {
  const width = Math.min(box.width, Math.max(1, pageWidth));
  const height = Math.min(box.height, Math.max(1, pageHeight));
  return {
    x: Math.min(Math.max(0, box.x), Math.max(0, pageWidth - width)),
    y: Math.min(Math.max(0, box.y), Math.max(0, pageHeight - height)),
    width,
    height,
  };
}

/**
 * The first free slot for a new card: down the right margin, then down the
 * left margin, then (if the page is full) stacked at the top right.
 */
export function placeEmbed(existing: readonly Box[], pageWidth: number, pageHeight: number): Box {
  const columns = [pageWidth - EMBED_WIDTH - EMBED_MARGIN, EMBED_MARGIN];
  for (const x of columns) {
    for (let y = EMBED_MARGIN; y + EMBED_HEIGHT <= pageHeight - EMBED_MARGIN; y += EMBED_HEIGHT + GAP) {
      const box = clampToPage({ x, y, width: EMBED_WIDTH, height: EMBED_HEIGHT }, pageWidth, pageHeight);
      if (!existing.some((e) => overlaps(e, box))) return box;
    }
  }
  return clampToPage({ x: columns[0]!, y: EMBED_MARGIN, width: EMBED_WIDTH, height: EMBED_HEIGHT }, pageWidth, pageHeight);
}

export type Nudge = 'up' | 'down' | 'side';

/** Moves a card a step up or down the page, or across to the other margin. */
export function nudgeEmbed(box: Box, nudge: Nudge, pageWidth: number, pageHeight: number): Box {
  const step = box.height + GAP;
  switch (nudge) {
    case 'up':
      return clampToPage({ ...box, y: box.y - step }, pageWidth, pageHeight);
    case 'down':
      return clampToPage({ ...box, y: box.y + step }, pageWidth, pageHeight);
    case 'side': {
      const onRight = box.x + box.width / 2 > pageWidth / 2;
      return clampToPage({ ...box, x: onRight ? EMBED_MARGIN : pageWidth - box.width - EMBED_MARGIN }, pageWidth, pageHeight);
    }
  }
}

/** Hotspot ids of embeds carry this prefix so the editor can tell them from links. */
export const EMBED_HOTSPOT_PREFIX = 'embed:';

/** Lays out placed cards as tappable hotspots, grouped by page index. Cards on pages not in the list are skipped. */
export function embedHotspots<E extends Box & { id: string; pageId: string }>(
  embeds: readonly E[],
  pageIndexById: ReadonlyMap<string, number>,
): { hotspots: Hotspot[]; byPage: Map<number, E[]> } {
  const hotspots: Hotspot[] = [];
  const byPage = new Map<number, E[]>();
  for (const e of embeds) {
    const pageIndex = pageIndexById.get(e.pageId);
    if (pageIndex == null) continue;
    hotspots.push({ id: `${EMBED_HOTSPOT_PREFIX}${e.id}`, pageIndex, x: e.x, y: e.y, width: e.width, height: e.height });
    byPage.set(pageIndex, [...(byPage.get(pageIndex) ?? []), e]);
  }
  return { hotspots, byPage };
}
