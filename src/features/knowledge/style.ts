import type { Palette } from '@/theme/colors';

import type { EdgeType, Level } from './model';

/**
 * Levels use one restrained ramp of the accent; Unexplored is neutral so
 * that "no evidence" never reads as a poor result.
 */
export const LEVEL_OPACITY: Record<Level, number> = {
  unexplored: 0,
  introduced: 0.16,
  recognized: 0.3,
  understood: 0.46,
  applied: 0.62,
  proficient: 0.8,
  mastered: 1,
};

export type NodeFill = { color: string; opacity: number; stroke: string };

export function levelFill(level: Level, colors: Palette): NodeFill {
  if (level === 'unexplored') return { color: colors.raised, opacity: 1, stroke: colors.hairlineStrong };
  return { color: colors.accent, opacity: LEVEL_OPACITY[level], stroke: colors.accent };
}

/** Ring opacity: firm estimates draw a solid ring, uncertain ones a faint one. */
export function ringOpacity(uncertainty: number): number {
  return 0.12 + 0.88 * (1 - Math.min(1, Math.max(0, uncertainty)));
}

type EdgeTone = 'strong' | 'muted' | 'accent' | 'warning';

export type EdgeStyle = { tone: EdgeTone; dash: string | undefined; arrow: boolean; width: number };

/**
 * Edge types are told apart by dash pattern and tone, with a legend:
 * structure (prerequisite, derived) solid; applications and implementations
 * in the accent; generalisation pairs in a neutral dash; contrasts and
 * confusions in the warning tone without arrows (they are symmetric).
 */
export const EDGE_STYLES: Record<EdgeType, EdgeStyle> = {
  prerequisite_of: { tone: 'strong', dash: undefined, arrow: true, width: 1.75 },
  derived_from: { tone: 'muted', dash: undefined, arrow: true, width: 1.25 },
  application_of: { tone: 'accent', dash: '6 4', arrow: true, width: 1.5 },
  computational_implementation_of: { tone: 'accent', dash: '2 4', arrow: true, width: 1.5 },
  physical_interpretation_of: { tone: 'accent', dash: '9 3 2 3', arrow: true, width: 1.5 },
  generalization_of: { tone: 'strong', dash: '6 4', arrow: true, width: 1.25 },
  special_case_of: { tone: 'strong', dash: '2 4', arrow: true, width: 1.25 },
  equivalent_representation: { tone: 'accent', dash: undefined, arrow: false, width: 1.25 },
  contrasts_with: { tone: 'warning', dash: '6 4', arrow: false, width: 1.25 },
  commonly_confused_with: { tone: 'warning', dash: '2 4', arrow: false, width: 1.5 },
};

export function edgeColor(tone: EdgeTone, colors: Palette): string {
  switch (tone) {
    case 'strong':
      return colors.textSecondary;
    case 'muted':
      return colors.textMuted;
    case 'accent':
      return colors.accent;
    case 'warning':
      return colors.warning;
  }
}

export const formatPercent = (p: number | null | undefined) => (p == null ? '–' : `${Math.round(p * 100)}%`);
