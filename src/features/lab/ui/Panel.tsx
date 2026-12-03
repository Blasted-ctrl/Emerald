import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Card, PressableScale, Text, TextField } from '@/components/ui';
import { useLayout } from '@/hooks/useLayout';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, radius, space } from '@/theme/tokens';

/** Content width from which the controls sit beside the canvas. */
const SIDE_BY_SIDE_MIN = 860;
export const PANEL_WIDTH = 340;

export function useLabLayout(): { wide: boolean; canvasHeight: number; compactHeight: number } {
  const { contentWidth, height, isTablet } = useLayout();
  const wide = contentWidth >= SIDE_BY_SIDE_MIN;
  const canvasHeight = wide
    ? Math.max(360, Math.min(900, height - (isTablet ? 230 : 200)))
    : Math.max(260, Math.min(460, Math.round(contentWidth * 0.8)));
  return { wide, canvasHeight, compactHeight: Math.max(220, Math.min(380, Math.round(height * 0.4))) };
}

/**
 * The experiment layout: a large canvas with a compact control panel beside
 * it on wide screens, or stacked underneath on narrow ones. In compact mode
 * (side-by-side comparison) only the canvas is shown.
 */
export function ExperimentFrame({ canvas, panel, compact }: { canvas: ReactNode; panel: ReactNode; compact?: boolean }) {
  const { wide } = useLabLayout();
  const insets = useSafeAreaInsets();
  if (compact) return <View>{canvas}</View>;
  if (!wide) {
    return (
      <View style={{ gap: space[5] }}>
        {canvas}
        <View style={{ gap: space[5] }}>{panel}</View>
      </View>
    );
  }
  return (
    <View style={styles.wide}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.canvas, { paddingBottom: insets.bottom + space[10] }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {canvas}
      </ScrollView>
      <ScrollView
        style={{ width: PANEL_WIDTH, flexGrow: 0 }}
        contentContainerStyle={{ gap: space[5], paddingBottom: insets.bottom + space[10] }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {panel}
      </ScrollView>
    </View>
  );
}

export function PanelSection({ title, detail, children }: { title: string; detail?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text variant="label" tone="secondary" accessibilityRole="header">
          {title}
        </Text>
        {detail ? (
          <Text variant="mono" tone="muted" tabular>
            {detail}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export type ReadoutRow = { label: string; value: string; /** The one figure that matters gets the accent. */ key?: boolean };

export function Readout({ rows }: { rows: readonly ReadoutRow[] }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.readout, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
      {rows.map((r, i) => (
        <View key={r.label} style={[styles.readoutRow, i > 0 && { borderTopColor: colors.hairline, borderTopWidth: StyleSheet.hairlineWidth }]}>
          <Text variant="small" tone="secondary" style={{ flexShrink: 1 }}>
            {r.label}
          </Text>
          <Text variant="mono" tabular tone={r.key ? 'accent' : 'primary'} style={{ fontSize: 13 }} numberOfLines={1}>
            {r.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Vertical list of options: easier to read than a segmented control when labels are long. */
export function ChoiceList<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  disabled,
}: {
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
  accessibilityLabel: string;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} style={{ gap: space[1] }}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <PressableScale
            key={o.value}
            static
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled: !!disabled }}
            accessibilityLabel={o.label}
            onPress={() => onChange(o.value)}
            style={({ pressed }) => [
              styles.choice,
              {
                borderColor: selected ? colors.primary : colors.hairline,
                backgroundColor: selected ? colors.accentSoft : pressed ? colors.pressed : colors.raised,
                opacity: disabled ? 0.6 : 1,
              },
            ]}
          >
            <View style={[styles.radio, { borderColor: selected ? colors.primary : colors.hairlineStrong }]}>
              {selected ? <View style={[styles.radioDot, { backgroundColor: colors.primary }]} /> : null}
            </View>
            <Text variant="body" style={{ flexShrink: 1 }}>
              {o.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

/** Text input for an expression with its parse error shown underneath. */
export function ExpressionInput({
  label,
  value,
  onChangeText,
  error,
  prefix,
}: {
  label: string;
  value: string;
  onChangeText: (s: string) => void;
  error: string | null;
  prefix?: string;
}) {
  return (
    <TextField
      label={prefix ? `${label}   ${prefix}` : label}
      value={value}
      onChangeText={onChangeText}
      error={error}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      style={{ fontFamily: fontFamily.mono, fontSize: 14 }}
    />
  );
}

/** "Assumptions and limits" note plus optional walkthrough steps and sources. */
export function NotesCard({ assumptions, steps, sources }: { assumptions?: string; steps?: readonly string[]; sources?: readonly string[] }) {
  if (!assumptions && !steps?.length && !sources?.length) return null;
  return (
    <Card style={{ gap: space[3], padding: space[4] }}>
      {assumptions ? (
        <View style={{ gap: space[1] }}>
          <Text variant="label" tone="secondary" accessibilityRole="header">
            Assumptions and limits
          </Text>
          <Text variant="small" tone="secondary">
            {assumptions}
          </Text>
        </View>
      ) : null}
      {steps?.length ? (
        <View style={{ gap: space[1] }}>
          <Text variant="label" tone="secondary" accessibilityRole="header">
            Walkthrough
          </Text>
          {steps.map((s, i) => (
            <Text key={i} variant="small" tone="secondary">
              <Text variant="mono" tone="muted" tabular>{`${i + 1}  `}</Text>
              {s}
            </Text>
          ))}
        </View>
      ) : null}
      {sources?.length ? (
        <View style={{ gap: space[1] }}>
          <Text variant="label" tone="secondary" accessibilityRole="header">
            Sources
          </Text>
          {sources.map((s, i) => (
            <Text key={i} variant="caption" tone="muted">
              {s}
            </Text>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  wide: { flexDirection: 'row', gap: space[5], flex: 1, alignItems: 'stretch' },
  canvas: { gap: space[3] },
  section: { gap: space[2] },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  readout: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, paddingHorizontal: space[3] },
  readoutRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 34, gap: space[3] },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 44,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: 1,
  },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 8, height: 8, borderRadius: 4 },
});
