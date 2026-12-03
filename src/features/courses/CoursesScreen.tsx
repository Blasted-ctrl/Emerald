import { useRouter } from 'expo-router';
import { BookOpen, ChevronDown, ChevronRight, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CourseIcon } from '@/components/CourseIcon';
import {
  Button,
  Card,
  CourseTab,
  EmptyState,
  Meta,
  PressableScale,
  Screen,
  SectionHeader,
  Text,
} from '@/components/ui';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';
import { describeDaysUntil } from '@/utils/date';

import { loadCourseSummaries, type CourseSummary } from './queries';

export function CoursesScreen() {
  const router = useRouter();
  const { contentWidth } = useLayout();
  const { data, error, loading, reload } = useQuery(loadCourseSummaries, [
    'courses',
    'assignments',
    'exams',
    'semesters',
  ]);
  const [showArchived, setShowArchived] = useState(false);

  const active = data?.filter((c) => !c.archivedAt) ?? [];
  const archived = data?.filter((c) => c.archivedAt) ?? [];
  const columns = contentWidth >= 1000 ? 3 : contentWidth >= 600 ? 2 : 1;

  return (
    <Screen
      title="Courses"
      subtitle={data ? `${active.length} active${archived.length ? `, ${archived.length} archived` : ''}` : undefined}
      actions={<Button label="New course" icon={Plus} variant="primary" onPress={() => router.push('/course-form')} />}
    >
      {error ? (
        <Card>
          <EmptyState icon={BookOpen} title="Courses could not be loaded" body={error.message} action={<Button label="Retry" onPress={reload} />} />
        </Card>
      ) : loading ? null : active.length === 0 && archived.length === 0 ? (
        <Card>
          <EmptyState
            icon={BookOpen}
            title="No courses yet"
            body="Add the courses you are taking this semester. Each one gets a workspace for its schedule, deadlines, notes and documents."
            action={<Button label="Add a course" icon={Plus} variant="primary" onPress={() => router.push('/course-form')} />}
          />
        </Card>
      ) : (
        <View style={{ gap: space[8] }}>
          <Grid columns={columns}>
            {active.map((c) => (
              <CourseCard key={c.id} course={c} onPress={() => router.push(`/courses/${c.id}`)} />
            ))}
          </Grid>
          {archived.length ? (
            <View>
              <PressableScale
                static
                accessibilityRole="button"
                accessibilityState={{ expanded: showArchived }}
                accessibilityLabel={`Archived courses, ${archived.length}`}
                onPress={() => setShowArchived((s) => !s)}
                style={styles.archivedToggle}
              >
                <SectionHeader
                  title="Archived"
                  detail={String(archived.length)}
                  style={{ marginBottom: 0 }}
                  action={<ToggleIcon open={showArchived} />}
                />
              </PressableScale>
              {showArchived ? (
                <Grid columns={columns}>
                  {archived.map((c) => (
                    <CourseCard key={c.id} course={c} onPress={() => router.push(`/courses/${c.id}`)} />
                  ))}
                </Grid>
              ) : null}
            </View>
          ) : null}
        </View>
      )}
    </Screen>
  );
}

function ToggleIcon({ open }: { open: boolean }) {
  const { colors } = useTheme();
  const Icon = open ? ChevronDown : ChevronRight;
  return <Icon size={iconSize.md} color={colors.textMuted} strokeWidth={iconStroke} />;
}

function Grid({ columns, children }: { columns: number; children: React.ReactNode[] }) {
  return (
    <View style={styles.grid}>
      {children.map((child, i) => (
        <View key={i} style={{ width: `${100 / columns}%`, padding: space[2] }}>
          {child}
        </View>
      ))}
    </View>
  );
}

export function CourseCard({ course, onPress }: { course: CourseSummary; onPress: () => void }) {
  const { colors } = useTheme();
  const meta = [course.code, course.professor].filter(Boolean).join('  ·  ');
  const progress = course.totalAssignments ? course.doneAssignments / course.totalAssignments : 0;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${course.name}${course.archivedAt ? ', archived' : ''}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: pressed ? colors.raised : colors.surface,
          borderColor: colors.hairline,
          opacity: course.archivedAt ? 0.7 : 1,
        },
      ]}
    >
      <View style={styles.cardHead}>
        <CourseTab color={course.color} height={40} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="title" numberOfLines={2}>
            {course.name}
          </Text>
          {meta ? (
            <Text variant="small" tone="secondary" numberOfLines={1}>
              {meta}
            </Text>
          ) : null}
        </View>
        <CourseIcon name={course.icon} color={colors.textMuted} size={iconSize.md} />
      </View>

      <View style={[styles.cardFoot, { borderTopColor: colors.hairline }]}>
        <View style={{ flex: 1, gap: space[2] }}>
          <View style={styles.footRow}>
            <Text variant="small" tone="secondary">
              {course.openAssignments ? `${course.openAssignments} open` : 'Nothing open'}
            </Text>
            {course.totalAssignments ? (
              <Meta>
                {course.doneAssignments}/{course.totalAssignments} done
              </Meta>
            ) : null}
          </View>
          <View style={[styles.track, { backgroundColor: colors.raised }]}>
            <View style={[styles.fill, { width: `${progress * 100}%`, backgroundColor: course.color }]} />
          </View>
        </View>
      </View>
      <Text variant="small" tone={course.nextExam ? 'primary' : 'muted'} numberOfLines={1}>
        {course.nextExam
          ? `${course.nextExam.title} ${describeDaysUntil(course.nextExam.startsAt)}`
          : course.semesterName ?? 'No exam scheduled'}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', margin: -space[2] },
  card: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space[5],
    gap: space[4],
    minHeight: 188,
  },
  cardHead: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
  cardFoot: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[4], flexDirection: 'row' },
  footRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  archivedToggle: { marginBottom: space[3] },
});
