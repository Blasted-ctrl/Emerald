import { StyleSheet, View } from 'react-native';

import { PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { isSameDay, weekdayNames } from '@/utils/date';

import type { Day, Entry } from './entries';

const MAX_CHIPS = 3;

function chipColor(e: Entry, fallback: string) {
  return e.color ?? fallback;
}

/**
 * Six-week month grid. Each day shows up to three entries as a coloured
 * mark and title; tapping a day selects it (its agenda shows beside or below).
 */
export function MonthView({
  days,
  month,
  selected,
  now,
  weekStartsOn,
  onSelect,
  onOpenDay,
}: {
  days: Day[];
  month: number;
  selected: number;
  now: number;
  weekStartsOn: 0 | 1;
  onSelect: (day: number) => void;
  onOpenDay: (day: number) => void;
}) {
  const { colors } = useTheme();
  const names = weekdayNames('short');
  const order = Array.from({ length: 7 }, (_, i) => names[(i + weekStartsOn) % 7]!);
  const weeks = Array.from({ length: Math.ceil(days.length / 7) }, (_, w) => days.slice(w * 7, w * 7 + 7));

  return (
    <View style={[styles.grid, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
      <View style={[styles.headRow, { borderBottomColor: colors.hairline }]}>
        {order.map((n) => (
          <Text key={n} variant="caption" tone="muted" style={styles.head}>
            {n}
          </Text>
        ))}
      </View>
      {weeks.map((week, w) => (
        <View key={week[0]!.day} style={[styles.week, w > 0 && { borderTopColor: colors.hairline, borderTopWidth: StyleSheet.hairlineWidth }]}>
          {week.map(({ day, entries }, i) => {
            const inMonth = new Date(day).getMonth() === new Date(month).getMonth();
            const isToday = isSameDay(day, now);
            const isSel = isSameDay(day, selected);
            const shown = entries.slice(0, MAX_CHIPS);
            const more = entries.length - shown.length;
            return (
              <PressableScale
                key={day}
                static
                accessibilityRole="button"
                accessibilityState={{ selected: isSel }}
                accessibilityLabel={`${new Date(day).toDateString()}, ${entries.length} ${entries.length === 1 ? 'item' : 'items'}`}
                onPress={() => (isSel ? onOpenDay(day) : onSelect(day))}
                style={({ pressed }) => [
                  styles.cell,
                  i > 0 && { borderLeftColor: colors.hairline, borderLeftWidth: StyleSheet.hairlineWidth },
                  { backgroundColor: isSel ? colors.accentSoft : pressed ? colors.raised : 'transparent' },
                ]}
              >
                <View style={[styles.dateBadge, isToday && { backgroundColor: colors.primary }]}>
                  <Text
                    variant="label"
                    tabular
                    style={{ color: isToday ? colors.onPrimary : inMonth ? colors.text : colors.textMuted }}
                  >
                    {new Date(day).getDate()}
                  </Text>
                </View>
                <View style={styles.chips}>
                  {shown.map((e) => (
                    <View key={e.key} style={styles.chip}>
                      <View style={[styles.mark, { backgroundColor: chipColor(e, colors.textMuted) }, e.kind === 'exam' && { backgroundColor: colors.warning }]} />
                      <Text
                        variant="caption"
                        numberOfLines={1}
                        style={[{ flex: 1, color: inMonth ? colors.textSecondary : colors.textMuted }, e.done && styles.done]}
                      >
                        {e.title}
                      </Text>
                    </View>
                  ))}
                  {more > 0 ? (
                    <Text variant="caption" tone="muted" tabular>
                      +{more} more
                    </Text>
                  ) : null}
                </View>
              </PressableScale>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  headRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  head: { flex: 1, paddingVertical: space[2], paddingHorizontal: space[2] },
  week: { flexDirection: 'row' },
  cell: { flex: 1, minHeight: 104, padding: space[1] + 2, gap: 2 },
  dateBadge: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  chips: { gap: 2 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 16 },
  mark: { width: 3, height: 12, borderRadius: 2 },
  done: { textDecorationLine: 'line-through' },
});
