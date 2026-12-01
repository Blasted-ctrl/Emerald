import { useWindowDimensions } from 'react-native';

import { breakpoints } from '@/theme/tokens';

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
};

export function useLayout(): LayoutInfo {
  const { width, height } = useWindowDimensions();
  const isTablet = width >= breakpoints.tablet;
  const isWide = width >= breakpoints.wide;
  return {
    width,
    height,
    isTablet,
    isWide,
    isLandscape: width > height,
    gutter: isWide ? 32 : isTablet ? 24 : 16,
  };
}
