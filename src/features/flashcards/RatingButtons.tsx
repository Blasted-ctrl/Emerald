import { Platform, StyleSheet, View } from 'react-native';

import { PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { GRADES, type Grade } from './srs';

const HINTS: Record<Grade, string> = {
  1: 'Forgot it: see it again soon',
  2: 'Recalled with real difficulty',
  3: 'Recalled after some thought',
  4: 'Recalled instantly',
};

/** Again / Hard / Good / Easy, each with the interval it would schedule. */
export function RatingButtons({
  intervals,
  onRate,
  disabled,
}: {
  intervals: Record<Grade, string> | undefined;
  onRate: (grade: Grade) => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const style = (grade: Grade) =>
    grade === 1
      ? { bg: colors.dangerSoft, fg: colors.danger, border: 'transparent' }
      : grade === 3
        ? { bg: colors.primary, fg: colors.onPrimary, border: 'transparent' }
        : { bg: colors.raised, fg: grade === 4 ? colors.accent : colors.text, border: colors.hairline };
  return (
    <View style={styles.row}>
      {GRADES.map(({ grade, label, key }) => {
        const s = style(grade);
        const interval = intervals?.[grade];
        return (
          <PressableScale
            key={grade}
            accessibilityRole="button"
            accessibilityLabel={interval ? `${label}, next review in ${interval}` : label}
            accessibilityHint={HINTS[grade]}
            accessibilityState={{ disabled: !!disabled }}
            disabled={disabled}
            onPress={() => onRate(grade)}
            style={[styles.button, { backgroundColor: s.bg, borderColor: s.border, opacity: disabled ? 0.6 : 1 }]}
          >
            <Text variant="bodyMedium" style={{ color: s.fg }}>
              {label}
            </Text>
            <Text variant="mono" tabular style={{ color: s.fg, opacity: 0.85 }}>
              {interval ?? ' '}
              {Platform.OS === 'web' ? `  ·  ${key}` : ''}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space[2] },
  button: {
    flex: 1,
    minHeight: 64,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: space[1],
  },
});
