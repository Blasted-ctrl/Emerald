import { Flag, Timer } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { PressableScale, Text } from '@/components/ui';
import { useNow } from '@/hooks/useNow';
import { showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';
import { formatClock } from '@/utils/date';

export type NavStatus = 'correct' | 'partial' | 'wrong' | 'review';

type Props = {
  count: number;
  current: number;
  answered: (index: number) => boolean;
  flagged: (index: number) => boolean;
  status?: (index: number) => NavStatus | null;
  onSelect: (index: number) => void;
  horizontal?: boolean;
};

/** Numbered grid (or strip on phones) showing answered, flagged and current questions. */
export function QuestionNavigator({ count, current, answered, flagged, status, onSelect, horizontal }: Props) {
  const { colors } = useTheme();
  const cells = Array.from({ length: count }, (_, i) => {
    const done = answered(i);
    const flag = flagged(i);
    const st = status?.(i) ?? null;
    const isCurrent = i === current;
    const tone = st === 'correct' ? colors.positive : st === 'wrong' ? colors.danger : st === 'partial' || st === 'review' ? colors.warning : null;
    const label = [
      `Question ${i + 1}`,
      done ? 'answered' : 'not answered',
      flag ? 'flagged' : null,
      st === 'correct' ? 'correct' : st === 'wrong' ? 'incorrect' : st === 'partial' ? 'partly correct' : st === 'review' ? 'needs review' : null,
    ]
      .filter(Boolean)
      .join(', ');
    return (
      <PressableScale
        key={i}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: isCurrent }}
        onPress={() => onSelect(i)}
        hitSlop={2}
        style={[
          styles.cell,
          {
            backgroundColor: done ? colors.accentSoft : colors.raised,
            borderColor: isCurrent ? colors.primary : tone ?? colors.hairline,
            borderWidth: isCurrent ? 2 : 1,
          },
        ]}
      >
        <Text variant="label" tabular tone={done ? 'primary' : 'secondary'}>
          {i + 1}
        </Text>
        {flag ? (
          <View style={styles.flag}>
            <Flag size={10} color={colors.warning} strokeWidth={2.5} fill={colors.warning} />
          </View>
        ) : null}
        {tone ? <View style={[styles.statusBar, { backgroundColor: tone }]} /> : null}
      </PressableScale>
    );
  });
  if (horizontal) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {cells}
      </ScrollView>
    );
  }
  return <View style={styles.grid}>{cells}</View>;
}

/**
 * Countdown for timed attempts. Warns at 5 and 1 minutes and calls
 * `onExpire` once when time is up (also right away when resuming late).
 */
export function ExamTimer({ deadline, onExpire }: { deadline: number; onExpire: () => void }) {
  const { colors } = useTheme();
  const now = useNow(1000);
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
  const warned = useRef<{ five: boolean; one: boolean; expired: boolean }>({ five: false, one: false, expired: false });

  useEffect(() => {
    const w = warned.current;
    if (remaining <= 0) {
      if (!w.expired) {
        w.expired = true;
        onExpire();
      }
    } else if (remaining <= 60) {
      if (!w.one) {
        w.one = true;
        w.five = true;
        showToast({ message: 'One minute left. Your answers are submitted when time runs out.' });
      }
    } else if (remaining <= 300 && !w.five) {
      w.five = true;
      showToast({ message: 'Five minutes left.' });
    }
  }, [remaining, onExpire]);

  const color = remaining <= 60 ? colors.danger : remaining <= 300 ? colors.warning : colors.text;
  return (
    <View
      style={[styles.timer, { borderColor: remaining <= 300 ? color : colors.hairline }]}
      accessible
      accessibilityRole="timer"
      accessibilityLabel={`Time left ${Math.floor(remaining / 60)} minutes ${remaining % 60} seconds`}
    >
      <Timer size={iconSize.sm} color={color} strokeWidth={iconStroke} />
      <Text variant="bodyMedium" tabular style={{ color, minWidth: 56 }}>
        {formatClock(remaining)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  strip: { flexDirection: 'row', gap: space[2], paddingVertical: space[1] },
  cell: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  flag: { position: 'absolute', top: 3, right: 3 },
  statusBar: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3 },
  timer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: 40,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: 1,
  },
});
