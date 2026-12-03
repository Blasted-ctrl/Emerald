import { useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Divider, IconButton, Screen, SegmentedControl, Text } from '@/components/ui';
import { useLayout } from '@/hooks/useLayout';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useSetting } from '@/stores/settingsStore';
import { space } from '@/theme/tokens';
import { addDays, atMinutes, format, isSameDay, startOfDay, startOfMonth, startOfWeek } from '@/utils/date';

import { DayView } from './DayView';
import { CALENDAR_TABLES, loadDays, type Day } from './entries';
import { EntryRow } from './EntryRow';
import { MonthView } from './MonthView';

type View3 = 'month' | 'week' | 'day';

/** First day shown and number of days loaded for a view around `anchor`. */
function rangeFor(view: View3, anchor: number, weekStartsOn: 0 | 1): { from: number; count: number } {
  if (view === 'day') return { from: startOfDay(anchor), count: 1 };
  if (view === 'week') return { from: startOfWeek(anchor, weekStartsOn), count: 7 };
  return { from: startOfWeek(startOfMonth(anchor), weekStartsOn), count: 42 };
}

function shift(view: View3, anchor: number, dir: 1 | -1): number {
  if (view === 'day') return addDays(anchor, dir);
  if (view === 'week') return addDays(anchor, 7 * dir);
  const d = new Date(startOfMonth(anchor));
  d.setMonth(d.getMonth() + dir);
  return d.getTime();
}

/**
 * Month, week and day views of everything with a time: class times, exams,
 * deadlines, logged study and your own (optionally repeating) events.
 */
export function CalendarScreen() {
  const router = useRouter();
  const { isTablet, contentWidth } = useLayout();
  // The month grid and the day's agenda side by side need about 960 points.
  const isWide = contentWidth >= 960;
  const weekStartsOn = useSetting('weekStartsOn');
  const now = useNow(60_000);
  const [view, setView] = useState<View3>('week');
  const [anchor, setAnchor] = useState(() => startOfDay(Date.now()));
  const { from, count } = rangeFor(view, anchor, weekStartsOn);
  const { data } = useQuery(() => loadDays(from, count), CALENDAR_TABLES, [from, count]);

  const title =
    view === 'month'
      ? format.monthYear(anchor)
      : view === 'week'
        ? `${format.dayMonth(from)} – ${format.dayMonth(addDays(from, 6))}`
        : format.fullDate(anchor);
  const isCurrent = rangeFor(view, now, weekStartsOn).from === from;
  const newEvent = () => {
    const base = isSameDay(anchor, now) ? now : atMinutes(anchor, 9 * 60);
    // Next full hour on the selected day.
    const start = Math.ceil(base / 3_600_000) * 3_600_000;
    router.push({ pathname: '/event-form', params: { start: String(start) } });
  };

  return (
    <Screen
      title="Calendar"
      subtitle={title}
      actions={
        <>
          <IconButton icon={ChevronLeft} label={`Previous ${view}`} onPress={() => setAnchor((a) => shift(view, a, -1))} />
          <Button label="Today" size="sm" disabled={isCurrent && isSameDay(anchor, now)} onPress={() => setAnchor(startOfDay(now))} />
          <IconButton icon={ChevronRight} label={`Next ${view}`} onPress={() => setAnchor((a) => shift(view, a, 1))} />
          <Button label="Event" icon={Plus} size="sm" variant="primary" onPress={newEvent} />
        </>
      }
      toolbar={
        <View style={styles.toolbar}>
          <View style={{ width: 300 }}>
            <SegmentedControl<View3>
              accessibilityLabel="Calendar view"
              value={view}
              onChange={setView}
              options={[
                { value: 'month', label: 'Month' },
                { value: 'week', label: 'Week' },
                { value: 'day', label: 'Day' },
              ]}
            />
          </View>
        </View>
      }
    >
      {!data ? null : view === 'month' ? (
        <View style={[styles.monthLayout, !isWide && styles.stack]}>
          <View style={{ flex: isWide ? 3 : undefined }}>
            <MonthView
              days={data}
              month={anchor}
              selected={anchor}
              now={now}
              weekStartsOn={weekStartsOn}
              onSelect={setAnchor}
              onOpenDay={(d) => {
                setAnchor(d);
                setView('day');
              }}
            />
          </View>
          <View style={{ flex: isWide ? 2 : undefined, minWidth: isTablet ? 300 : undefined }}>
            <DayAgenda day={data.find((d) => isSameDay(d.day, anchor)) ?? { day: anchor, entries: [] }} now={now} />
          </View>
        </View>
      ) : view === 'week' ? (
        <Card padded={false}>
          {data.map((d, i) => (
            <View key={d.day}>
              {i > 0 ? <Divider /> : null}
              <WeekDayRow day={d} now={now} compact={!isTablet} />
            </View>
          ))}
        </Card>
      ) : (
        <DayView day={data[0]!} now={now} />
      )}
    </Screen>
  );
}

function DayAgenda({ day, now }: { day: Day; now: number }) {
  const today = isSameDay(day.day, now);
  return (
    <Card>
      <Text variant="label" tone={today ? 'accent' : 'secondary'}>
        {today ? 'Today' : format.weekday(day.day)}
      </Text>
      <Text variant="title" style={{ marginBottom: space[2] }}>
        {format.fullDate(day.day)}
      </Text>
      {day.entries.length ? (
        day.entries.map((e) => <EntryRow key={e.key} entry={e} compact />)
      ) : (
        <Text variant="small" tone="muted" style={{ paddingVertical: space[2] }}>
          Nothing scheduled
        </Text>
      )}
    </Card>
  );
}

function WeekDayRow({ day, now, compact }: { day: Day; now: number; compact?: boolean }) {
  const today = isSameDay(day.day, now);
  return (
    <View style={styles.day}>
      <View style={styles.dayLabel}>
        <Text variant="label" tone={today ? 'accent' : 'secondary'}>
          {format.weekdayShort(day.day)}
        </Text>
        <Text variant="heading" tabular tone={today ? 'accent' : 'primary'}>
          {new Date(day.day).getDate()}
        </Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        {day.entries.length === 0 ? (
          <Text variant="small" tone="muted" style={{ paddingVertical: space[3] }}>
            Nothing scheduled
          </Text>
        ) : (
          day.entries.map((e) => <EntryRow key={e.key} entry={e} compact={compact} />)
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  toolbar: { paddingTop: space[2], paddingBottom: space[3] },
  monthLayout: { flexDirection: 'row', gap: space[5], alignItems: 'flex-start' },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  day: { flexDirection: 'row', gap: space[4], padding: space[4], paddingLeft: space[5] },
  dayLabel: { width: 48, alignItems: 'flex-start', paddingTop: space[1] },
});
