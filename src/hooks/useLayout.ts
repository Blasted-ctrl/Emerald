import { useWindowDimensions } from 'react-native';

import { useSettingsStore } from '@/stores/settingsStore';
import { breakpoints, layout } from '@/theme/tokens';

export type LayoutInfo = {
  width: number;
  height: number;
  /** Sidebar navigation and split layouts. */
  isTablet: boolean;
  /** Room for three dashboard columns / side-by-side panes. */
  isWide: boolean;
  isLandscape: boolean;
  /** Horizontal page gutter for this width. */
  gutter: number;
  /** Width left for a screen's content beside the sidebar (the full width on phones). */
  contentWidth: number;
  /**
   * Whether a screen's content has room for two columns. Decided by the
   * space beside the sidebar, not the device: a tablet in portrait has a
   * tablet's sidebar but only about 550 points for content.
   */
  twoColumns: boolean;
};

/** Content width from which two columns read comfortably. */
const TWO_COLUMN_MIN = 760;

export function useLayout(): LayoutInfo {
  const { width, height } = useWindowDimensions();
  const collapsed = useSettingsStore((s) => s.settings.sidebarCollapsed);
  const isTablet = width >= breakpoints.tablet;
  const isWide = width >= breakpoints.wide;
  const contentWidth = isTablet ? width - (collapsed ? layout.sidebarCollapsedWidth : layout.sidebarWidth) : width;
  return {
    width,
    height,
    isTablet,
    isWide,
    isLandscape: width > height,
    gutter: isWide ? 32 : isTablet ? 24 : 16,
    contentWidth,
    twoColumns: contentWidth >= TWO_COLUMN_MIN,
  };
}
