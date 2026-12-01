import { useRouter } from 'expo-router';
import { Pause, Timer } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { PressableScale, Text } from '@/components/ui';
import { useNow } from '@/hooks/useNow';
import { useFocusStore } from '@/stores/focusStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';
import { formatClock } from '@/utils/date';

import { elapsedMs, remainingMs } from './timer';

export function phaseLabel(phase: string, mode: string): string {
  if (mode === 'stopwatch') return 'Stopwatch';
  if (phase === 'work') return 'Focus';
  if (phase === 'long_break') return 'Long break';
  return 'Break';
}

/** Live readout of the running focus session; null when none is active. */
export function useFocusReadout() {
  const active = useFocusStore((s) => s.active);
  const now = useNow(1000, !!active && active.pausedAt == null);
  if (!active) return null;
  const remaining = remainingMs(active, now);
  const shown = remaining ?? elapsedMs(active, now);
  return {
    active,
    now,
    clock: formatClock(shown / 1000),
    label: phaseLabel(active.phase, active.mode),
    paused: active.pausedAt != null,
  };
}

/** Compact indicator for the sidebar. Collapsed: icon only with the time read out to screen readers. */
export function FocusIndicator({ collapsed }: { collapsed: boolean }) {
  const { colors } = useTheme();
  const router = useRouter();
  const readout = useFocusReadout();
  if (!readout) return null;
  const Icon = readout.paused ? Pause : Timer;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${readout.label} ${readout.paused ? 'paused' : 'running'}, ${readout.clock}. Open focus mode`}
      onPress={() => router.navigate('/focus')}
      style={[
        styles.pill,
        { backgroundColor: colors.accentSoft, borderColor: colors.hairline },
        collapsed && styles.pillCollapsed,
      ]}
    >
      <Icon size={iconSize.sm} color={colors.accent} strokeWidth={iconStroke} />
      {collapsed ? null : (
        <View style={styles.text}>
          <Text variant="label" tone="accent">
            {readout.label}
          </Text>
          <Text variant="mono" tone="accent" tabular>
            {readout.paused ? `${readout.clock} paused` : readout.clock}
          </Text>
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: 40,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pillCollapsed: { justifyContent: 'center', paddingHorizontal: 0, width: 40, alignSelf: 'center' },
  text: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
