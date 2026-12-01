import { Easing } from 'react-native-reanimated';

/**
 * Emerald design tokens.
 *
 * Direction: a private study desk. Quiet graphite-ink chrome, emerald used
 * rarely (primary action, selection, the one figure that matters). Course
 * colours appear as a narrow divider tab, like the coloured tabs in a ring
 * binder, and nowhere else in the chrome.
 */

/** 4pt grid. */
export const space = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
} as const;

export const radius = {
  xs: 4,
  sm: 6,
  md: 10,
  lg: 14,
  xl: 18,
  pill: 999,
} as const;

/** Concentric radius: inner = outer - padding, never below 4. */
export function innerRadius(outer: number, padding: number): number {
  return Math.max(4, outer - padding);
}

export const fontFamily = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  mono: 'JetBrainsMono_400Regular',
  monoMedium: 'JetBrainsMono_500Medium',
} as const;

export type TextVariant =
  | 'caption'
  | 'small'
  | 'body'
  | 'bodyMedium'
  | 'label'
  | 'title'
  | 'heading'
  | 'display'
  | 'figure'
  | 'mono';

type TypeStyle = {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing?: number;
};

export const typography: Record<TextVariant, TypeStyle> = {
  caption: { fontFamily: fontFamily.regular, fontSize: 12, lineHeight: 16, letterSpacing: 0.1 },
  small: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 18 },
  body: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 22 },
  bodyMedium: { fontFamily: fontFamily.medium, fontSize: 15, lineHeight: 22 },
  label: { fontFamily: fontFamily.medium, fontSize: 13, lineHeight: 18 },
  title: { fontFamily: fontFamily.medium, fontSize: 17, lineHeight: 24 },
  heading: { fontFamily: fontFamily.medium, fontSize: 22, lineHeight: 28, letterSpacing: -0.2 },
  display: { fontFamily: fontFamily.medium, fontSize: 30, lineHeight: 36, letterSpacing: -0.5 },
  figure: { fontFamily: fontFamily.monoMedium, fontSize: 28, lineHeight: 32 },
  mono: { fontFamily: fontFamily.mono, fontSize: 12, lineHeight: 16 },
};

export const iconSize = { sm: 16, md: 18, lg: 22 } as const;
export const iconStroke = 1.75;

/** Minimum touch target (Material 48dp; we use 44 visual + hitSlop). */
export const touchTarget = 44;

export const motion = {
  easing: Easing.bezier(0.22, 1, 0.36, 1),
  duration: {
    press: 140,
    fast: 180,
    base: 240,
    enter: 360,
  },
  pressScale: 0.97,
  riseDistance: 8,
  stagger: 45,
} as const;

/** Layout breakpoints in dp. */
export const breakpoints = {
  /** Below this: phone layout with bottom navigation. */
  tablet: 768,
  /** At or above this: wide tablet layout (multi-column dashboards). */
  wide: 1100,
} as const;

export const layout = {
  sidebarWidth: 248,
  sidebarCollapsedWidth: 72,
  contentMaxWidth: 1480,
  formMaxWidth: 560,
} as const;
