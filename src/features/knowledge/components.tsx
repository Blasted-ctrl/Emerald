import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { LEVEL_LABELS, LEVELS, levelRank, type Level } from './model';
import { levelFill } from './style';

/** Small swatch in the level colour (neutral outline for Unexplored). */
export function LevelSwatch({ level, size = 12 }: { level: Level; size?: number }) {
  const { colors } = useTheme();
  const fill = levelFill(level, colors);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 1, borderColor: fill.stroke, backgroundColor: colors.surface, overflow: 'hidden' }}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: fill.color, opacity: fill.opacity }]} />
    </View>
  );
}

export function LevelLabel({ level }: { level: Level }) {
  return (
    <View style={styles.levelLabel}>
      <LevelSwatch level={level} />
      <Text variant="label" tone={level === 'unexplored' ? 'muted' : 'primary'} numberOfLines={1}>
        {LEVEL_LABELS[level]}
      </Text>
    </View>
  );
}

/** Seven steps, filled up to the current level. */
export function LevelMeter({ level }: { level: Level }) {
  const { colors } = useTheme();
  const rank = levelRank(level);
  return (
    <View style={styles.meter} accessible accessibilityLabel={`Level ${rank + 1} of ${LEVELS.length}: ${LEVEL_LABELS[level]}`}>
      {LEVELS.slice(1).map((l, i) => {
        const on = i + 1 <= rank;
        const fill = levelFill(l, colors);
        return (
          <View key={l} style={[styles.step, { backgroundColor: colors.raised }]}>
            {on ? <View style={[StyleSheet.absoluteFill, { backgroundColor: fill.color, opacity: fill.opacity, borderRadius: 2 }]} /> : null}
          </View>
        );
      })}
    </View>
  );
}

export function DetailSection({ title, detail, action, children }: { title: string; detail?: string; action?: ReactNode; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.section, { borderTopColor: colors.hairline }]}>
      <View style={styles.sectionHead}>
        <View style={styles.sectionTitle}>
          <Text variant="label" tone="secondary" accessibilityRole="header">
            {title}
          </Text>
          {detail ? (
            <Text variant="mono" tone="muted" tabular>
              {detail}
            </Text>
          ) : null}
        </View>
        {action}
      </View>
      {children}
    </View>
  );
}

/** Label/value pair in a stats row. */
export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'muted' }) {
  return (
    <View style={styles.stat}>
      <Text variant="caption" tone="muted" numberOfLines={1}>
        {label}
      </Text>
      <Text variant="bodyMedium" tabular tone={tone === 'muted' ? 'muted' : 'primary'} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  levelLabel: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  meter: { flexDirection: 'row', gap: 3 },
  step: { flex: 1, height: 6, borderRadius: 2, overflow: 'hidden' },
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[4], gap: space[3] },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2], minHeight: 36 },
  sectionTitle: { flexDirection: 'row', alignItems: 'baseline', gap: space[2], flexShrink: 1 },
  stat: { gap: 2, minWidth: 72, flexShrink: 1, borderRadius: radius.sm },
});
