import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { format, isSameDay, minutesOfDay } from '@/utils/date';

import { entryTime, type Day } from './entries';
import { EntryRow } from './EntryRow';
import { HOUR, layoutTimed } from './layout';


/** A single day on an hour grid, with all-day items and deadlines listed above it. */
export function DayView({ day, now }: { day: Day; now: number }) {
  const { colors } = useTheme();
  const router = useRouter();
  const untimed = day.entries.filter((e) => e.allDay || e.kind === 'deadline');
  const timed = day.entries.filter((e) => !e.allDay && e.kind !== 'deadline');
  const earliest = Math.min(...timed.map((e) => (e.at <= day.day ? 0 : Math.floor(minutesOfDay(e.at) / 60))), 7);
  const firstHour = Math.max(0, Math.min(7, earliest));
  const lastHour = 24;
  const blocks = layoutTimed(timed, day.day, firstHour, lastHour);
  const hours = Array.from({ length: lastHour - firstHour }, (_, i) => firstHour + i);
  const showNow = isSameDay(now, day.day) && minutesOfDay(now) >= firstHour * 60;
  const nowTop = ((minutesOfDay(now) - firstHour * 60) / 60) * HOUR;

  return (
    <View style={{ gap: space[4] }}>
      {untimed.length ? (
        <View style={[styles.untimed, { backgroundColor: colors.surface, borderColor: colors.hairline }]}>
          {untimed.map((e) => (
            <EntryRow key={e.key} entry={e} compact />
          ))}
        </View>
      ) : null}
      <View style={[styles.grid, { backgroundColor: colors.surface, borderColor: colors.hairline }]}>
        {hours.map((h) => (
          <View key={h} style={[styles.hour, { borderTopColor: colors.hairline }]}>
            <Text variant="mono" tone="muted" tabular numberOfLines={1} style={styles.hourLabel}>
              {format.time(new Date(day.day).setHours(h, 0, 0, 0))}
            </Text>
          </View>
        ))}
        <View style={styles.lane} pointerEvents="box-none">
          {blocks.map(({ entry: e, top, height, column, columns }) => {
            const tint = e.color ?? colors.textMuted;
            return (
              <PressableScale
                key={e.key}
                static
                disabled={!e.href}
                accessibilityRole={e.href ? 'button' : 'text'}
                accessibilityLabel={`${entryTime(e, format.time)}, ${e.title}`}
                onPress={() => e.href && router.push(e.href as never)}
                style={[
                  styles.block,
                  {
                    top,
                    height,
                    left: `${(column / columns) * 100}%`,
                    width: `${100 / columns}%`,
                    opacity: e.done ? 0.55 : 1,
                  },
                ]}
              >
                <View style={[styles.blockInner, { backgroundColor: colors.raised, borderLeftColor: e.kind === 'exam' ? colors.warning : tint }]}>
                  <Text variant="label" numberOfLines={height > 40 ? 2 : 1}>
                    {e.title}
                  </Text>
                  {height > 44 ? (
                    <Text variant="caption" tone="muted" numberOfLines={1} tabular>
                      {entryTime(e, format.time)}  ·  {e.detail}
                    </Text>
                  ) : null}
                </View>
              </PressableScale>
            );
          })}
          {showNow ? <View style={[styles.now, { top: nowTop, backgroundColor: colors.danger }]} pointerEvents="none" /> : null}
        </View>
      </View>
      {!day.entries.length ? (
        <Text variant="small" tone="muted">
          Nothing scheduled. Add an event, or plan study time for an upcoming exam.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  untimed: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space[2] },
  grid: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  hour: { height: HOUR, borderTopWidth: StyleSheet.hairlineWidth },
  hourLabel: { width: 76, paddingLeft: space[3], paddingTop: 4 },
  lane: { position: 'absolute', top: 0, bottom: 0, left: 84, right: space[3] },
  block: { position: 'absolute', paddingRight: 3 },
  blockInner: { flex: 1, borderRadius: radius.sm, borderLeftWidth: 3, paddingHorizontal: space[2], paddingVertical: 3, overflow: 'hidden' },
  now: { position: 'absolute', left: -6, right: 0, height: 2, borderRadius: 1 },
});
