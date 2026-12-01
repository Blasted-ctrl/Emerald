import { CalendarDays, ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useNow } from '@/hooks/useNow';
import { useSetting } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';
import {
  addDays,
  atMinutes,
  format,
  formatMinutes,
  isSameDay,
  minutesOfDay,
  startOfDay,
  startOfMonth,
  startOfWeek,
  weekdayNames,
} from '@/utils/date';

import { IconButton } from './Button';
import { FieldLabel } from './Field';
import { PressableScale } from './Pressable';
import { Text } from './Text';

type Props = {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  /** 'date' keeps the time at the default; 'datetime' also edits the time. */
  mode?: 'date' | 'datetime';
  /** Minutes after midnight used when a date is first picked. */
  defaultMinutes?: number;
  allowClear?: boolean;
  required?: boolean;
  error?: string | null;
};

/**
 * Inline date (and time) picker. Built in-app rather than with the platform
 * dialog so it looks the same on Android, iOS and web, and works inside
 * modal routes.
 */
export function DateTimeField({
  label,
  value,
  onChange,
  mode = 'datetime',
  defaultMinutes = 23 * 60 + 59,
  allowClear = true,
  required,
  error,
}: Props) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);

  const display =
    value == null ? 'Not set' : mode === 'datetime' ? format.dateTime(value) : format.shortDate(value);

  return (
    <View style={{ gap: space[2] }}>
      <FieldLabel label={label} required={required} />
      <View style={styles.row}>
        <PressableScale
          static
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${display}`}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((o) => !o)}
          style={[
            styles.trigger,
            {
              backgroundColor: colors.raised,
              borderColor: error ? colors.danger : open ? colors.primary : colors.hairline,
            },
          ]}
        >
          <CalendarDays size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
          <Text variant="body" tone={value == null ? 'muted' : 'primary'} tabular>
            {display}
          </Text>
        </PressableScale>
        {allowClear && value != null ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Clear ${label}`}
            onPress={() => onChange(null)}
            style={styles.clear}
            hitSlop={6}
          >
            <Text variant="label" tone="secondary">
              Clear
            </Text>
          </PressableScale>
        ) : null}
      </View>
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
      {open ? (
        <View style={[styles.popover, { backgroundColor: colors.surface, borderColor: colors.hairlineStrong }]}>
          <MonthGrid
            value={value}
            onPick={(day) => {
              const minutes = value != null ? minutesOfDay(value) : defaultMinutes;
              onChange(atMinutes(day, minutes));
              if (mode === 'date') setOpen(false);
            }}
          />
          {mode === 'datetime' && value != null ? (
            <TimeStepper
              label="Time"
              minutes={minutesOfDay(value)}
              step={5}
              onChange={(m) => onChange(atMinutes(value, m))}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function MonthGrid({ value, onPick }: { value: number | null; onPick: (day: number) => void }) {
  const { colors } = useTheme();
  const weekStartsOn = useSetting('weekStartsOn');
  const [month, setMonth] = useState(() => startOfMonth(value ?? Date.now()));
  const today = useNow(60_000);

  const days = useMemo(() => {
    const first = startOfWeek(month, weekStartsOn);
    return Array.from({ length: 42 }, (_, i) => addDays(first, i));
  }, [month, weekStartsOn]);

  const names = weekdayNames('short');
  const header = Array.from({ length: 7 }, (_, i) => names[(i + weekStartsOn) % 7]!);
  const currentMonth = new Date(month).getMonth();

  const shift = (delta: number) => {
    const d = new Date(month);
    d.setMonth(d.getMonth() + delta);
    setMonth(startOfMonth(d.getTime()));
  };

  return (
    <View style={{ gap: space[2] }}>
      <View style={styles.monthHeader}>
        <IconButton icon={ChevronLeft} label="Previous month" onPress={() => shift(-1)} size={36} />
        <Text variant="label">{format.monthYear(month)}</Text>
        <IconButton icon={ChevronRight} label="Next month" onPress={() => shift(1)} size={36} />
      </View>
      <View style={styles.week}>
        {header.map((n) => (
          <Text key={n} variant="caption" tone="muted" align="center" style={styles.cell}>
            {n}
          </Text>
        ))}
      </View>
      {[0, 1, 2, 3, 4, 5].map((w) => (
        <View key={w} style={styles.week}>
          {days.slice(w * 7, w * 7 + 7).map((d) => {
            const selected = value != null && isSameDay(d, value);
            const isToday = isSameDay(d, today);
            const outside = new Date(d).getMonth() !== currentMonth;
            return (
              <PressableScale
                key={d}
                accessibilityRole="button"
                accessibilityLabel={format.fullDate(d)}
                accessibilityState={{ selected }}
                onPress={() => onPick(startOfDay(d))}
                style={[
                  styles.cell,
                  styles.day,
                  selected && { backgroundColor: colors.primary },
                  !selected && isToday && { borderColor: colors.accent, borderWidth: 1 },
                ]}
              >
                <Text
                  variant="small"
                  tabular
                  align="center"
                  tone={selected ? 'onPrimary' : outside ? 'muted' : 'primary'}
                >
                  {new Date(d).getDate()}
                </Text>
              </PressableScale>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function TimeStepper({
  label,
  minutes,
  onChange,
  step = 15,
  min = 0,
  max = 1439,
}: {
  label: string;
  minutes: number;
  onChange: (m: number) => void;
  step?: number;
  min?: number;
  max?: number;
}) {
  const { colors } = useTheme();
  const clamp = (m: number) => Math.min(max, Math.max(min, m));
  return (
    <View style={styles.stepperRow}>
      <Text variant="label" tone="secondary" style={{ minWidth: 48 }}>
        {label}
      </Text>
      <View style={[styles.stepper, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
        <IconButton icon={Minus} label={`${label} earlier by an hour`} size={36} onPress={() => onChange(clamp(minutes - 60))} />
        <IconButton icon={ChevronLeft} label={`${label} earlier by ${step} minutes`} size={36} onPress={() => onChange(clamp(minutes - step))} />
        <Text variant="bodyMedium" tabular align="center" style={{ minWidth: 76 }} accessibilityLiveRegion="polite">
          {formatMinutes(minutes)}
        </Text>
        <IconButton icon={ChevronRight} label={`${label} later by ${step} minutes`} size={36} onPress={() => onChange(clamp(minutes + step))} />
        <IconButton icon={Plus} label={`${label} later by an hour`} size={36} onPress={() => onChange(clamp(minutes + 60))} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  trigger: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: space[3],
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
  },
  clear: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[1] },
  popover: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space[3],
    gap: space[3],
  },
  monthHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  week: { flexDirection: 'row' },
  cell: { flex: 1 },
  day: {
    height: 40,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    margin: 1,
  },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], flexWrap: 'wrap' },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 2,
  },
});
