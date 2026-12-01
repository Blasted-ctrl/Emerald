import { ScrollView, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

import { PressableScale } from './Pressable';
import { Text } from './Text';

/** Underlined text tabs for switching views inside a page. */
export function TabStrip<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: readonly { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.root, { borderBottomColor: colors.hairline }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {tabs.map((t) => {
          const selected = t.value === value;
          return (
            <PressableScale
              key={t.value}
              static
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={t.count != null ? `${t.label}, ${t.count}` : t.label}
              onPress={() => onChange(t.value)}
              style={styles.tab}
            >
              <View style={styles.label}>
                <Text variant="label" tone={selected ? 'primary' : 'secondary'}>
                  {t.label}
                </Text>
                {t.count ? (
                  <Text variant="mono" tone="muted" tabular>
                    {t.count}
                  </Text>
                ) : null}
              </View>
              <View style={[styles.indicator, { backgroundColor: selected ? colors.accent : 'transparent' }]} />
            </PressableScale>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { borderBottomWidth: StyleSheet.hairlineWidth, marginTop: space[5] },
  row: { gap: space[6] },
  tab: { minHeight: 44, justifyContent: 'flex-end' },
  label: { flexDirection: 'row', alignItems: 'baseline', gap: space[2], paddingBottom: space[3] },
  indicator: { height: 2, borderRadius: 1 },
});
