import { StyleSheet, View } from 'react-native';

import { CourseTab, Meta, PressableScale, Text } from '@/components/ui';
import type { PracticeExamSummary } from '@/database/repositories/practice';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { format } from '@/utils/date';

import { Badge, formatRatio, useRatioColor } from './components';
import { formatPoints } from './model';

export function examMeta(e: PracticeExamSummary): string {
  return [
    `${e.questionCount} question${e.questionCount === 1 ? '' : 's'}`,
    `${formatPoints(e.totalPoints)} pts`,
    e.timeLimitMinutes ? `${e.timeLimitMinutes} min` : 'Untimed',
  ].join(' · ');
}

export function ExamCard({ exam: e, onPress }: { exam: PracticeExamSummary; onPress: () => void }) {
  const { colors } = useTheme();
  const lastColor = useRatioColor(e.lastRatio);
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${e.title}, ${examMeta(e)}${e.attemptCount ? `, last score ${formatRatio(e.lastRatio)}, best ${formatRatio(e.bestRatio)}` : ', not attempted'}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? colors.raised : colors.surface, borderColor: colors.hairline }]}
    >
      <View style={styles.head}>
        {e.courseColor ? <CourseTab color={e.courseColor} height={36} /> : null}
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyMedium" numberOfLines={2}>
            {e.title}
          </Text>
          <Text variant="small" tone="secondary" numberOfLines={1}>
            {e.courseName ?? 'No course'}
          </Text>
        </View>
      </View>
      {e.source === 'ai' || e.openAttemptId ? (
        <View style={styles.badges}>
          {e.source === 'ai' ? <Badge label="AI generated" /> : null}
          {e.openAttemptId ? <Badge label="In progress" tone="warning" /> : null}
        </View>
      ) : null}
      <Meta>{examMeta(e)}</Meta>
      <View style={[styles.stats, { borderColor: colors.hairline }]}>
        <Stat label="Last" value={formatRatio(e.lastRatio)} color={e.lastRatio == null ? undefined : lastColor} />
        <Stat label="Best" value={formatRatio(e.bestRatio)} />
        <Stat label="Attempts" value={String(e.attemptCount)} />
        <Stat label="Taken" value={e.lastAttemptAt ? format.dayMonth(e.lastAttemptAt) : 'Never'} />
      </View>
    </PressableScale>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="label" tabular numberOfLines={1} style={color ? { color } : undefined}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space[4], gap: space[3] },
  head: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
  badges: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },
  stats: { flexDirection: 'row', gap: space[3], borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[3] },
});
