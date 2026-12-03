import { Minus, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { IconButton, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

import { formatNumber } from '../engines/plot';
import type { Variable } from '../schema';

function decimalsOf(step: number): number {
  const s = String(step);
  const i = s.indexOf('.');
  return i < 0 ? 0 : Math.min(6, s.length - i - 1);
}

/** Snaps to the variable's step grid and range. */
export function snapToStep(variable: Pick<Variable, 'min' | 'max' | 'step'>, raw: number): number {
  const { min, max, step } = variable;
  const k = Math.round((raw - min) / step);
  const v = Math.min(max, Math.max(min, min + k * step));
  return Number(v.toFixed(decimalsOf(step)));
}

const THUMB = 18;

/**
 * Slider for one schema variable: drag or tap the track, or use the step
 * buttons. Works with screen readers as an adjustable control.
 */
export function VariableSlider({
  variable,
  onChange,
  disabled,
}: {
  variable: Variable;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const [trackW, setTrackW] = useState(0);
  const { min, max, value } = variable;
  const frac = (value - min) / (max - min);
  const name = variable.label ? `${variable.name}, ${variable.label}` : variable.name;
  const shown = `${formatNumber(value, 4)}${variable.unit ? ` ${variable.unit}` : ''}`;

  const setFromX = (x: number) => {
    if (!trackW) return;
    const next = snapToStep(variable, min + (Math.min(trackW, Math.max(0, x)) / trackW) * (max - min));
    if (next !== value) onChange(next);
  };
  const nudge = (dir: 1 | -1) => {
    const next = snapToStep(variable, value + dir * variable.step);
    if (next !== value) onChange(next);
  };

  const pan = Gesture.Pan()
    .runOnJS(true)
    .enabled(!disabled)
    .activeOffsetX([-4, 4])
    .failOffsetY([-12, 12])
    .onUpdate((e) => setFromX(e.x - THUMB / 2));
  const tap = Gesture.Tap()
    .runOnJS(true)
    .enabled(!disabled)
    .onEnd((e, ok) => {
      if (ok) setFromX(e.x - THUMB / 2);
    });

  const onLayout = (e: LayoutChangeEvent) => setTrackW(Math.max(0, e.nativeEvent.layout.width - THUMB));

  return (
    <View style={[styles.root, disabled && { opacity: 0.5 }]}>
      <View style={styles.head}>
        <Text variant="mono" tone="secondary" numberOfLines={1} style={styles.name}>
          {variable.name}
          {variable.label ? <Text variant="caption" tone="muted">{`  ${variable.label}`}</Text> : null}
        </Text>
        <Text variant="mono" tabular>
          {shown}
        </Text>
      </View>
      <View style={styles.row}>
        <IconButton icon={Minus} label={`Decrease ${variable.name}`} size={32} disabled={disabled || value <= min} onPress={() => nudge(-1)} />
        <GestureDetector gesture={Gesture.Race(pan, tap)}>
          <View
            collapsable={false}
            onLayout={onLayout}
            style={styles.track}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={name}
            accessibilityValue={{ min, max, now: value, text: shown }}
            accessibilityState={{ disabled: !!disabled }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
          >
            <View style={[styles.rail, { backgroundColor: colors.hairlineStrong }]} />
            <View style={[styles.fill, { width: trackW * frac, backgroundColor: colors.primary }]} />
            <View
              style={[
                styles.thumb,
                { left: trackW * frac, backgroundColor: colors.surface, borderColor: colors.primary },
              ]}
            />
          </View>
        </GestureDetector>
        <IconButton icon={Plus} label={`Increase ${variable.name}`} size={32} disabled={disabled || value >= max} onPress={() => nudge(1)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: space[1] },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space[2] },
  name: { flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  track: { flex: 1, height: 44, justifyContent: 'center' },
  rail: { position: 'absolute', left: THUMB / 2, right: THUMB / 2, height: 3, borderRadius: 2 },
  fill: { position: 'absolute', left: THUMB / 2, height: 3, borderRadius: 2 },
  thumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2, borderWidth: 2 },
});
