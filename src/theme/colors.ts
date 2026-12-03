import type { AccentId } from '@/types/models';

/**
 * Semantic colour roles. Components never use raw hex values; they read a
 * role from the active palette.
 */
export type Palette = {
  scheme: 'light' | 'dark';
  /** App background behind everything. */
  background: string;
  /** Sidebar and other "deepest" chrome. */
  chrome: string;
  /** Cards, panels, sheets. */
  surface: string;
  /** Raised controls, inputs, active rows. */
  raised: string;
  /** Pressed state for neutral rows. */
  pressed: string;
  hairline: string;
  hairlineStrong: string;

  text: string;
  textSecondary: string;
  textMuted: string;
  /** Text on a filled primary button. */
  onPrimary: string;

  /** Filled primary action. */
  primary: string;
  primaryPressed: string;
  /** Accent used as ink: selected labels, links, the key figure. */
  accent: string;
  /** Faint accent wash for selection backgrounds. */
  accentSoft: string;

  positive: string;
  warning: string;
  danger: string;
  dangerSoft: string;

  /** Modal scrim. */
  scrim: string;
  /** Inverted surface for toasts. */
  inverseSurface: string;
  inverseText: string;
  inverseAccent: string;
  inverseDanger: string;
  /** Neutral steps used in charts for non-highlighted series. */
  chartMuted: string;
  chartGrid: string;
};

export const brand = {
  emerald: '#10B981',
  deepEmerald: '#047857',
  jade: '#34D399',
  ink: '#101412',
  inkSurface: '#191F1C',
  paper: '#F7F9F7',
  white: '#FFFFFF',
} as const;

type AccentTones = {
  label: string;
  /** Filled buttons and the key figure on dark backgrounds. */
  dark: string;
  darkPressed: string;
  /** Accent used as ink (labels, links) on dark backgrounds. */
  darkInk: string;
  /** Text on a dark-theme filled button. */
  darkOn: string;
  /** Filled buttons and accent ink on light backgrounds (4.5:1 on white). */
  light: string;
  lightPressed: string;
  /** Lighter accent for inverse (dark) toasts in the light theme. */
  inverse: string;
  rgb: string;
};

/**
 * Accent choices. Each keeps 4.5:1 contrast: white text on the light-theme
 * fill, dark text on the dark-theme fill. Emerald is the brand default.
 */
export const ACCENTS: Record<AccentId, AccentTones> = {
  emerald: { label: 'Emerald', dark: brand.emerald, darkPressed: '#0EA371', darkInk: brand.jade, darkOn: '#04261B', light: brand.deepEmerald, lightPressed: '#036A4C', inverse: brand.jade, rgb: '16, 185, 129' },
  teal: { label: 'Teal', dark: '#14B8A6', darkPressed: '#0FA394', darkInk: '#2DD4BF', darkOn: '#042F2B', light: '#0F766E', lightPressed: '#0B5F58', inverse: '#2DD4BF', rgb: '20, 184, 166' },
  sky: { label: 'Sky', dark: '#38BDF8', darkPressed: '#22AEEB', darkInk: '#7DD3FC', darkOn: '#06283A', light: '#0369A1', lightPressed: '#02598A', inverse: '#7DD3FC', rgb: '56, 189, 248' },
  amber: { label: 'Amber', dark: '#F59E0B', darkPressed: '#E08E06', darkInk: '#FBBF24', darkOn: '#3A2402', light: '#B45309', lightPressed: '#9A4607', inverse: '#FBBF24', rgb: '245, 158, 11' },
  rose: { label: 'Rose', dark: '#FB7185', darkPressed: '#F25A71', darkInk: '#FDA4AF', darkOn: '#3D0A14', light: '#BE123C', lightPressed: '#A10F33', inverse: '#FDA4AF', rgb: '251, 113, 133' },
};

export function darkPaletteFor(accentId: AccentId): Palette {
  const a = ACCENTS[accentId];
  return {
    scheme: 'dark',
    background: brand.ink,
    chrome: '#0C0F0D',
    surface: brand.inkSurface,
    raised: '#222A26',
    pressed: '#2A332F',
    hairline: 'rgba(227, 234, 230, 0.08)',
    hairlineStrong: 'rgba(227, 234, 230, 0.14)',

    text: '#E3EAE6',
    textSecondary: '#9EAAA4',
    textMuted: '#7E8A84',
    onPrimary: a.darkOn,

    primary: a.dark,
    primaryPressed: a.darkPressed,
    accent: a.darkInk,
    accentSoft: `rgba(${a.rgb}, 0.14)`,

    positive: '#3FCF8E',
    warning: '#D9A53A',
    danger: '#F2706A',
    dangerSoft: 'rgba(242, 112, 106, 0.12)',

    scrim: 'rgba(2, 5, 4, 0.62)',
    inverseSurface: '#E3EAE6',
    inverseText: brand.ink,
    inverseAccent: a.light,
    inverseDanger: '#B42318',
    chartMuted: '#2F3833',
    chartGrid: 'rgba(227, 234, 230, 0.06)',
  };
}

export function lightPaletteFor(accentId: AccentId): Palette {
  const a = ACCENTS[accentId];
  return {
    scheme: 'light',
    background: brand.paper,
    chrome: '#EEF2EF',
    surface: brand.white,
    raised: '#EDF1EE',
    pressed: '#E3E8E5',
    hairline: 'rgba(16, 20, 18, 0.08)',
    hairlineStrong: 'rgba(16, 20, 18, 0.14)',

    text: '#111614',
    textSecondary: '#4A5551',
    textMuted: '#66716C',
    onPrimary: '#FFFFFF',

    primary: a.light,
    primaryPressed: a.lightPressed,
    accent: a.light,
    accentSoft: `rgba(${a.rgb}, 0.12)`,

    positive: '#15803D',
    warning: '#9A6700',
    danger: '#C8312B',
    dangerSoft: 'rgba(200, 49, 43, 0.08)',

    scrim: 'rgba(10, 14, 12, 0.42)',
    inverseSurface: '#111614',
    inverseText: brand.paper,
    inverseAccent: a.inverse,
    inverseDanger: '#FF8A80',
    chartMuted: '#D5DDD9',
    chartGrid: 'rgba(16, 20, 18, 0.06)',
  };
}

export const darkPalette: Palette = darkPaletteFor('emerald');
export const lightPalette: Palette = lightPaletteFor('emerald');

/**
 * Course colours. Chosen to stay legible as a 3px tab and as a dot on both
 * the light paper and the dark ink backgrounds.
 */
export const courseColors = [
  { id: 'emerald', value: '#10B981', label: 'Emerald' },
  { id: 'teal', value: '#14B8A6', label: 'Teal' },
  { id: 'sky', value: '#38BDF8', label: 'Sky' },
  { id: 'blue', value: '#3B82F6', label: 'Blue' },
  { id: 'indigo', value: '#6366F1', label: 'Indigo' },
  { id: 'violet', value: '#A855F7', label: 'Violet' },
  { id: 'rose', value: '#F43F5E', label: 'Rose' },
  { id: 'orange', value: '#F97316', label: 'Orange' },
  { id: 'amber', value: '#EAB308', label: 'Amber' },
  { id: 'slate', value: '#64748B', label: 'Slate' },
] as const;

export const defaultCourseColor = courseColors[0].value;
