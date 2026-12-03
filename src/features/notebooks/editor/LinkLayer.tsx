import { FileText, Globe, Link2, NotebookPen } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import type { ResolvedLink } from '@/database/repositories/noteLinks';
import type { Hotspot } from '@/features/ink/surface/InkSurface';
import { useTheme } from '@/theme/ThemeProvider';

/** Badge size in page units (a page is 1000 wide). */
export const LINK_BADGE = 34;
const PAGE_BADGE_GAP = 8;
const PAGE_BADGE_TOP = 14;
// Paper stays light in both themes, so the badge rim and dimmed state use fixed tones.
const PAPER_EDGE = '#FFFFFF';
const PAPER_DIM = '#E3E7E4';
const INK_DIM = '#7E8A84';

/** Where a link's tappable badge sits on its page: the region's top-right corner, or the page's top-right margin for page links. */
export function linkBadgeBox(link: ResolvedLink, pageWidth: number, pageLinkIndex: number): { x: number; y: number } {
  if (link.region) {
    const x = Math.min(pageWidth - LINK_BADGE, link.region.x + link.region.width - LINK_BADGE / 2);
    return { x: Math.max(0, x), y: Math.max(0, link.region.y - LINK_BADGE / 2) };
  }
  return { x: pageWidth - LINK_BADGE - PAGE_BADGE_TOP - pageLinkIndex * (LINK_BADGE + PAGE_BADGE_GAP), y: PAGE_BADGE_TOP };
}

/** Lays out every link of one notebook as hotspots for the ink surface. */
export function linkHotspots(
  links: readonly ResolvedLink[],
  pageIndexById: ReadonlyMap<string, number>,
  pageWidths: readonly number[],
): { hotspots: Hotspot[]; byPage: Map<number, { link: ResolvedLink; x: number; y: number }[]> } {
  const hotspots: Hotspot[] = [];
  const byPage = new Map<number, { link: ResolvedLink; x: number; y: number }[]>();
  const pageLinkCount = new Map<number, number>();
  for (const link of links) {
    const pageIndex = pageIndexById.get(link.sourcePageId);
    if (pageIndex == null) continue;
    let n = 0;
    if (!link.region) {
      n = pageLinkCount.get(pageIndex) ?? 0;
      pageLinkCount.set(pageIndex, n + 1);
    }
    const { x, y } = linkBadgeBox(link, pageWidths[pageIndex] ?? 1000, n);
    hotspots.push({ id: link.id, pageIndex, x, y, width: LINK_BADGE, height: LINK_BADGE });
    const list = byPage.get(pageIndex) ?? [];
    list.push({ link, x, y });
    byPage.set(pageIndex, list);
  }
  return { hotspots, byPage };
}

/** Link regions (a faint dashed outline) and their badges, drawn in page coordinates over the ink. */
export function LinkLayer({ items }: { items: readonly { link: ResolvedLink; x: number; y: number }[] }) {
  const { colors } = useTheme();
  return (
    <>
      {items.map(({ link, x, y }) => {
        const Icon =
          link.target.kind === 'url' ? Globe : link.target.kind === 'document' ? FileText : link.region ? Link2 : NotebookPen;
        const dim = link.missing || link.trashed;
        return (
          <View key={link.id} pointerEvents="none" style={StyleSheet.absoluteFill}>
            {link.region ? (
              <View
                style={[
                  styles.region,
                  {
                    left: link.region.x,
                    top: link.region.y,
                    width: link.region.width,
                    height: link.region.height,
                    borderColor: colors.primary,
                  },
                ]}
              />
            ) : null}
            <View
              style={[
                styles.badge,
                { left: x, top: y, backgroundColor: dim ? PAPER_DIM : colors.primary, borderColor: PAPER_EDGE },
              ]}
            >
              <Icon size={18} color={dim ? INK_DIM : colors.onPrimary} strokeWidth={2} />
            </View>
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  region: { position: 'absolute', borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 6, opacity: 0.5 },
  badge: {
    position: 'absolute',
    width: LINK_BADGE,
    height: LINK_BADGE,
    borderRadius: LINK_BADGE / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
