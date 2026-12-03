import type { Anchor, Suggestion } from '@/database/repositories/suggestions';

/**
 * Data for the suggestion layer: which suggestions show on a page, where,
 * and with which number. Pure, so the layer can be tested without React.
 */

/** Padding around a selection so the outline does not sit on the ink. */
export const ANCHOR_PAD = 10;
/** Smallest outline drawn, so a tiny selection is still visible. */
export const MIN_ANCHOR = 24;

/** A selection's bounds turned into an anchor box inside the page. */
export function anchorFromBounds(
  bbox: { minX: number; minY: number; maxX: number; maxY: number },
  page: { width: number; height: number },
  pad = ANCHOR_PAD,
): Anchor {
  let x = Math.max(0, bbox.minX - pad);
  let y = Math.max(0, bbox.minY - pad);
  let right = Math.min(page.width, bbox.maxX + pad);
  let bottom = Math.min(page.height, bbox.maxY + pad);
  if (right - x < MIN_ANCHOR) {
    const c = (x + right) / 2;
    x = Math.max(0, Math.min(page.width - MIN_ANCHOR, c - MIN_ANCHOR / 2));
    right = x + MIN_ANCHOR;
  }
  if (bottom - y < MIN_ANCHOR) {
    const c = (y + bottom) / 2;
    y = Math.max(0, Math.min(page.height - MIN_ANCHOR, c - MIN_ANCHOR / 2));
    bottom = y + MIN_ANCHOR;
  }
  return { x, y, width: right - x, height: bottom - y };
}

/**
 * Stable numbers for a notebook's visible suggestions: oldest is 1. Numbers
 * match between the page markers and the cards in the panel.
 */
export function numberSuggestions(list: readonly Suggestion[]): Map<string, number> {
  const visible = list.filter((s) => !s.dismissedAt).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  return new Map(visible.map((s, i) => [s.id, i + 1]));
}

export type PageMarker = {
  id: string;
  n: number;
  box: Anchor;
  /** Where the number badge sits (page coordinates), kept inside the page. */
  badge: { x: number; y: number };
  live: boolean;
  active: boolean;
  failed: boolean;
};

export const BADGE_SIZE = 22;

/** Markers for one page: anchored, not dismissed suggestions, in number order. */
export function markersForPage(
  list: readonly Suggestion[],
  pageId: string,
  page: { width: number; height: number },
  activeId: string | null,
): PageMarker[] {
  const numbers = numberSuggestions(list);
  return list
    .filter((s) => s.pageId === pageId && s.anchor && !s.dismissedAt && numbers.has(s.id))
    .map((s) => {
      const box = s.anchor!;
      const bx = Math.min(page.width - BADGE_SIZE, Math.max(0, box.x + box.width - BADGE_SIZE / 2));
      const by = Math.min(page.height - BADGE_SIZE, Math.max(0, box.y - BADGE_SIZE / 2));
      return {
        id: s.id,
        n: numbers.get(s.id)!,
        box,
        badge: { x: bx, y: by },
        live: s.origin === 'live',
        active: s.id === activeId,
        failed: s.status === 'error',
      };
    })
    .sort((a, b) => a.n - b.n);
}

/** The marker under a tap (badge first, then the box), for selecting a suggestion from the page. */
export function markerAt(markers: readonly PageMarker[], x: number, y: number): PageMarker | null {
  for (let i = markers.length - 1; i >= 0; i--) {
    const m = markers[i]!;
    if (x >= m.badge.x && x <= m.badge.x + BADGE_SIZE && y >= m.badge.y && y <= m.badge.y + BADGE_SIZE) return m;
  }
  for (let i = markers.length - 1; i >= 0; i--) {
    const m = markers[i]!;
    if (x >= m.box.x && x <= m.box.x + m.box.width && y >= m.box.y && y <= m.box.y + m.box.height) return m;
  }
  return null;
}

/** "Selection on page 3", "Page 3", "Whole notebook", ... */
export function scopeLabel(s: Pick<Suggestion, 'scope' | 'origin'> & { pageNumber?: number | null }): string {
  const p = s.pageNumber ? ` ${s.pageNumber}` : '';
  if (s.origin === 'live') return `Live check, page${p}`;
  switch (s.scope) {
    case 'selection':
      return `Selection on page${p}`;
    case 'page':
      return `Page${p}`;
    case 'notebook':
      return 'Whole notebook';
    case 'folder':
      return 'Folder';
    case 'document':
      return p ? `Page${p}` : 'Document';
  }
}
