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
  mint: '#34D399',
  ink: '#0D1117',
  inkSurface: '#161B22',
  paper: '#F6F8F7',
  white: '#FFFFFF',
} as const;

export const darkPalette: Palette = {
  scheme: 'dark',
  background: brand.ink,
  chrome: '#0A0D12',
  surface: brand.inkSurface,
  raised: '#1F2630',
  pressed: '#262E39',
  hairline: 'rgba(230, 237, 243, 0.08)',
  hairlineStrong: 'rgba(230, 237, 243, 0.14)',

  text: '#E6EDF3',
  textSecondary: '#9DA7B3',
  textMuted: '#7D8794',
  onPrimary: '#04261B',

  primary: brand.emerald,
  primaryPressed: '#0EA371',
  accent: brand.mint,
  accentSoft: 'rgba(16, 185, 129, 0.14)',

  positive: '#3FCF8E',
  warning: '#D9A53A',
  danger: '#F2706A',
  dangerSoft: 'rgba(242, 112, 106, 0.12)',

  scrim: 'rgba(1, 4, 9, 0.62)',
  inverseSurface: '#E6EDF3',
  inverseText: '#0D1117',
  inverseAccent: brand.deepEmerald,
  inverseDanger: '#B42318',
  chartMuted: '#2E3742',
  chartGrid: 'rgba(230, 237, 243, 0.06)',
};

export const lightPalette: Palette = {
  scheme: 'light',
  background: brand.paper,
  chrome: '#EEF2F0',
  surface: brand.white,
  raised: '#EDF1EF',
  pressed: '#E3E8E6',
  hairline: 'rgba(17, 24, 22, 0.08)',
  hairlineStrong: 'rgba(17, 24, 22, 0.14)',

  text: '#111816',
  textSecondary: '#4A5552',
  textMuted: '#66716D',
  onPrimary: '#FFFFFF',

  primary: brand.deepEmerald,
  primaryPressed: '#036A4C',
  accent: brand.deepEmerald,
  accentSoft: 'rgba(16, 185, 129, 0.12)',

  positive: '#15803D',
  warning: '#9A6700',
  danger: '#C8312B',
  dangerSoft: 'rgba(200, 49, 43, 0.08)',

  scrim: 'rgba(10, 14, 12, 0.42)',
  inverseSurface: '#111816',
  inverseText: '#F6F8F7',
  inverseAccent: brand.mint,
  inverseDanger: '#FF8A80',
  chartMuted: '#D5DDDA',
  chartGrid: 'rgba(17, 24, 22, 0.06)',
};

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
