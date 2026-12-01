import { Minus, Plus } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { FieldLabel, IconButton, PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import type { Grader } from './model';

/** Selectable chip (radio or checkbox semantics). */
export function Chip({
  label,
  selected,
  onPress,
  role = 'radio',
  leading,
  disabled,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  role?: 'radio' | 'checkbox' | 'button';
  leading?: ReactNode;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole={role}
      accessibilityState={role === 'checkbox' ? { checked: selected, disabled } : { selected, disabled }}
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? colors.accentSoft : colors.raised,
          borderColor: selected ? colors.accent : colors.hairline,
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      {leading}
      <Text variant="label" tone={selected ? 'primary' : 'secondary'} numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

/** Number input with − and + buttons. */
export function Stepper({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  format = (n) => String(n),
  hideLabel,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  step?: number;
  format?: (n: number) => string;
  hideLabel?: boolean;
}) {
  const { colors } = useTheme();
  const set = (n: number) => onChange(Math.min(max, Math.max(min, Math.round(n * 100) / 100)));
  return (
    <View style={{ gap: space[2] }}>
      {hideLabel ? null : <FieldLabel label={label} />}
      <View style={[styles.stepper, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
        <IconButton icon={Minus} label={`Decrease ${label.toLowerCase()}`} size={40} disabled={value <= min} onPress={() => set(value - step)} />
        <Text
          variant="bodyMedium"
          tabular
          align="center"
          style={styles.stepperValue}
          accessibilityLabel={`${label}: ${format(value)}`}
          accessibilityLiveRegion="polite"
        >
          {format(value)}
        </Text>
        <IconButton icon={Plus} label={`Increase ${label.toLowerCase()}`} size={40} disabled={value >= max} onPress={() => set(value + step)} />
      </View>
    </View>
  );
}

export type BadgeTone = 'neutral' | 'positive' | 'warning' | 'danger' | 'accent';

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: BadgeTone }) {
  const { colors } = useTheme();
  const fg = { neutral: colors.textSecondary, positive: colors.positive, warning: colors.warning, danger: colors.danger, accent: colors.accent }[tone];
  return (
    <View style={[styles.badge, { borderColor: tone === 'neutral' ? colors.hairlineStrong : fg }]}>
      <Text variant="caption" style={{ color: fg }} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export const GRADER_LABELS: Record<Grader, string> = { auto: 'Auto', ai: 'AI', manual: 'Manual' };

export function GraderBadge({ grader }: { grader: Grader | null }) {
  if (!grader) return <Badge label="Needs review" tone="warning" />;
  return <Badge label={`Graded: ${GRADER_LABELS[grader]}`} />;
}

/** Colour for an accuracy or score ratio. */
export function useRatioColor(ratio: number | null): string {
  const { colors } = useTheme();
  if (ratio == null) return colors.chartMuted;
  if (ratio < 0.5) return colors.danger;
  if (ratio < 0.75) return colors.warning;
  return colors.positive;
}

export function RatioBar({ ratio }: { ratio: number }) {
  const { colors } = useTheme();
  const color = useRatioColor(ratio);
  return (
    <View style={[styles.track, { backgroundColor: colors.raised }]}>
      <View style={[styles.fill, { width: `${Math.max(0, Math.min(1, ratio)) * 100}%`, backgroundColor: color }]} />
    </View>
  );
}

export function formatRatio(ratio: number | null): string {
  return ratio == null ? '–' : `${Math.round(ratio * 100)}%`;
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: 40,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 280,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 2,
  },
  stepperValue: { minWidth: 72 },
  badge: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    paddingHorizontal: space[2],
    paddingVertical: 2,
    alignSelf: 'flex-start',
  },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
});
