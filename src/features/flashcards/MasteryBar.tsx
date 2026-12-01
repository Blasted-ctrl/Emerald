import { StyleSheet, View } from 'react-native';

import { Dot, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

import { MASTERED_STABILITY_DAYS } from './srs';

/** Stacked bar of cards by stage: new, learning, young, mastered. */
export function MasteryBar({ fresh, learning, young, mastered }: { fresh: number; learning: number; young: number; mastered: number }) {
  const { colors } = useTheme();
  const total = fresh + learning + young + mastered;
  const segments = [
    { key: 'new', label: 'New', value: fresh, color: colors.chartMuted },
    { key: 'learning', label: 'Learning', value: learning, color: colors.warning },
    { key: 'young', label: 'Young', value: young, color: colors.textMuted },
    { key: 'mastered', label: 'Mastered', value: mastered, color: colors.primary },
  ];
  return (
    <View style={{ gap: space[3] }}>
      <View
        style={[styles.track, { backgroundColor: colors.raised }]}
        accessibilityRole="progressbar"
        accessibilityLabel={`${mastered} of ${total} cards mastered`}
      >
        {total
          ? segments
              .filter((s) => s.value > 0)
              .map((s) => <View key={s.key} style={{ flex: s.value, backgroundColor: s.color }} />)
          : null}
      </View>
      <View style={styles.legend}>
        {segments.map((s) => (
          <View key={s.key} style={styles.legendItem}>
            <Dot color={s.color} />
            <Text variant="small" tone="secondary">
              {s.label}
            </Text>
            <Text variant="small" tabular>
              {s.value}
            </Text>
          </View>
        ))}
      </View>
      <Text variant="caption" tone="muted">
        Mastered cards have a memory stability of {MASTERED_STABILITY_DAYS} days or more; young cards are learned but below that.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 8, borderRadius: 4, overflow: 'hidden', flexDirection: 'row', gap: 2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[5], rowGap: space[2] },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
