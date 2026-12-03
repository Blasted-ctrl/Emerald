import { useRouter } from 'expo-router';
import { Check, Repeat } from 'lucide-react-native';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { CourseTab, PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { format } from '@/utils/date';

import { entryTime, type Entry } from './entries';

export const ENTRY_TONE: Record<Entry['kind'], 'warning' | 'accent' | 'secondary'> = {
  exam: 'warning',
  study: 'accent',
  class: 'secondary',
  deadline: 'secondary',
  event: 'secondary',
};

/** One calendar entry in a list: time, course tab, title and detail. */
export const EntryRow = memo(function EntryRow({ entry: e, compact }: { entry: Entry; compact?: boolean }) {
  const { colors } = useTheme();
  const router = useRouter();
  // Compact rows (month side panel) show the start only, so the time never truncates.
  const time = compact && !e.allDay && e.kind !== 'deadline' ? format.time(e.at) : entryTime(e, format.time);
  return (
    <PressableScale
      static
      disabled={!e.href}
      accessibilityRole={e.href ? 'button' : 'text'}
      accessibilityLabel={`${time}, ${e.title}, ${e.detail}${e.done ? ', done' : ''}`}
      onPress={() => e.href && router.push(e.href as never)}
      style={({ pressed }) => [styles.entry, { backgroundColor: pressed ? colors.raised : 'transparent', opacity: e.done ? 0.55 : 1 }]}
    >
      <Text variant="mono" tone="muted" tabular numberOfLines={1} style={{ width: compact ? 76 : 128 }}>
        {time}
      </Text>
      {e.color ? <CourseTab color={e.color} height={30} /> : <View style={[styles.noCourse, { backgroundColor: colors.hairlineStrong }]} />}
      <View style={{ flex: 1, gap: 1 }}>
        <View style={styles.titleRow}>
          {e.done ? <Check size={14} color={colors.positive} strokeWidth={2.25} /> : null}
          <Text variant="body" numberOfLines={1} style={[{ flexShrink: 1 }, e.done && styles.doneText]}>
            {e.title}
          </Text>
          {e.repeats ? <Repeat size={12} color={colors.textMuted} strokeWidth={2} /> : null}
        </View>
        <Text variant="small" numberOfLines={1} tone={e.plan ? 'accent' : ENTRY_TONE[e.kind]}>
          {e.detail}
        </Text>
      </View>
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  entry: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 48, paddingHorizontal: space[2], borderRadius: radius.md },
  noCourse: { width: 3, height: 30, borderRadius: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  doneText: { textDecorationLine: 'line-through' },
});
