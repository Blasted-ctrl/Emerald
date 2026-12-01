import { useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { CourseTab, PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import { assignmentsRepo } from '@/database/repositories/assignments';
import { mutate } from '@/stores/dataStore';
import { showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { Assignment, Course } from '@/types/models';
import { calendarDaysBetween, describeDue } from '@/utils/date';

type Props = {
  assignment: Assignment;
  /** Shows the course name and tab (for cross-course lists). */
  course?: Pick<Course, 'name' | 'code' | 'color'>;
  /** Reference time for due labels; pass the screen's clock so rows agree. */
  now: number;
};

export async function toggleAssignment(a: Assignment) {
  const next = a.status === 'done' ? 'todo' : 'done';
  try {
    await mutate(['assignments'], () => assignmentsRepo.setStatus(db(), a.id, next));
    if (next === 'done') {
      showToast({
        message: `Completed ${a.title}`,
        actionLabel: 'Undo',
        onAction: () => {
          mutate(['assignments'], () => assignmentsRepo.setStatus(db(), a.id, a.status)).catch(showError);
        },
      });
    }
  } catch (e) {
    showError(e);
  }
}

export function AssignmentRow({ assignment: a, course, now }: Props) {
  const { colors } = useTheme();
  const router = useRouter();
  const done = a.status === 'done';
  const overdue = !done && a.dueAt != null && a.dueAt < now;
  const dueSoon = !done && a.dueAt != null && !overdue && calendarDaysBetween(now, a.dueAt) <= 1;

  return (
    <View style={styles.row}>
      <PressableScale
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={`Mark ${a.title} ${done ? 'not done' : 'done'}`}
        onPress={() => toggleAssignment(a)}
        hitSlop={8}
        style={styles.checkHit}
      >
        <View
          style={[
            styles.check,
            {
              borderColor: done ? colors.primary : colors.hairlineStrong,
              backgroundColor: done ? colors.primary : 'transparent',
            },
          ]}
        >
          {done ? <Check size={14} color={colors.onPrimary} strokeWidth={2.5} /> : null}
        </View>
      </PressableScale>
      <PressableScale
        static
        accessibilityRole="button"
        accessibilityLabel={`Edit ${a.title}`}
        onPress={() => router.push({ pathname: '/assignment-form', params: { id: a.id } })}
        style={({ pressed }) => [styles.body, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
      >
        {course ? <CourseTab color={course.color} height={32} /> : null}
        <View style={{ flex: 1, gap: 2 }}>
          <Text
            variant="body"
            tone={done ? 'muted' : 'primary'}
            numberOfLines={2}
            style={done ? { textDecorationLine: 'line-through' } : undefined}
          >
            {a.title}
          </Text>
          <Text variant="small" tone={overdue ? 'danger' : dueSoon ? 'warning' : 'secondary'} numberOfLines={1}>
            {[course?.code || course?.name, a.dueAt != null ? describeDue(a.dueAt, now) : 'No due date']
              .filter(Boolean)
              .join('  ·  ')}
          </Text>
        </View>
        {a.priority === 2 && !done ? (
          <Text variant="caption" tone="warning">
            High
          </Text>
        ) : null}
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
  checkHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -space[2] },
  check: {
    width: 22,
    height: 22,
    borderRadius: radius.xs + 2,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[2],
    paddingHorizontal: space[2],
    borderRadius: radius.md,
  },
});
