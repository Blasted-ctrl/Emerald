import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { CourseTab, PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { Course, Exam } from '@/types/models';
import { calendarDaysBetween, format } from '@/utils/date';

/** Exam with a countdown figure; opens its Command Center. Past exams are dimmed. */
export function ExamRow({
  exam,
  course,
  now,
}: {
  exam: Exam;
  course?: Pick<Course, 'name' | 'code' | 'color'>;
  now: number;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const days = calendarDaysBetween(now, exam.startsAt);
  const past = exam.startsAt < now;
  const countdown = past ? 'done' : days === 0 ? 'today' : days === 1 ? '1 day' : `${days} days`;
  const meta = [
    course?.code || course?.name,
    format.dateTime(exam.startsAt),
    exam.location,
    exam.weightPercent != null ? `${exam.weightPercent}%` : null,
  ]
    .filter(Boolean)
    .join('  ·  ');

  return (
    <PressableScale
      static
      accessibilityRole="button"
      accessibilityLabel={`${exam.title}, ${format.dateTime(exam.startsAt)}. Open`}
      onPress={() => router.push({ pathname: '/exam-center', params: { examId: exam.id } })}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? colors.raised : 'transparent', opacity: past ? 0.55 : 1 },
      ]}
    >
      {course ? <CourseTab color={course.color} height={36} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="body" numberOfLines={1}>
          {exam.title}
        </Text>
        <Text variant="small" tone="secondary" numberOfLines={1}>
          {meta}
        </Text>
      </View>
      <Text
        variant="mono"
        tabular
        tone={!past && days <= 3 ? 'warning' : 'muted'}
        style={styles.countdown}
      >
        {countdown}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 56,
    paddingVertical: space[2],
    paddingHorizontal: space[2],
    marginHorizontal: -space[2],
    borderRadius: radius.md,
  },
  countdown: { minWidth: 56, textAlign: 'right' },
});
