import { useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, CourseTab, Divider, IconButton, PressableScale, Screen, Text } from '@/components/ui';
import { db } from '@/database/client';
import { assignmentsRepo } from '@/database/repositories/assignments';
import { coursesRepo } from '@/database/repositories/courses';
import { examsRepo } from '@/database/repositories/exams';
import { studySessionsRepo } from '@/database/repositories/studySessions';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useSetting } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { addDays, atMinutes, format, formatDuration, isSameDay, startOfWeek } from '@/utils/date';

type Entry = {
  key: string;
  at: number;
  endAt: number | null;
  kind: 'class' | 'exam' | 'deadline' | 'study';
  title: string;
  detail: string;
  color: string | null;
  done?: boolean;
  onPressPath?: { pathname: string; params?: Record<string, string> } | string;
};

async function loadWeek(weekStart: number) {
  const weekEnd = addDays(weekStart, 7);
  const [meetings, exams, assignments, sessions, courses] = await Promise.all([
    coursesRepo.listAllActiveMeetings(db()),
    examsRepo.listBetween(db(), weekStart, weekEnd),
    assignmentsRepo.listDueBetween(db(), weekStart, weekEnd),
    studySessionsRepo.listOverlapping(db(), weekStart, weekEnd),
    coursesRepo.list(db(), { includeArchived: true }),
  ]);
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const days: { day: number; entries: Entry[] }[] = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(weekStart, i);
    const weekday = new Date(day).getDay();
    const entries: Entry[] = [
      ...meetings
        .filter((m) => m.weekday === weekday)
        .map<Entry>((m) => ({
          key: `m${m.id}`,
          at: atMinutes(day, m.startMinute),
          endAt: atMinutes(day, m.endMinute),
          kind: 'class',
          title: m.course.name,
          detail: [m.kind[0]!.toUpperCase() + m.kind.slice(1), m.location].filter(Boolean).join('  ·  '),
          color: m.course.color,
          onPressPath: `/courses/${m.courseId}`,
        })),
      ...exams
        .filter((e) => isSameDay(e.startsAt, day))
        .map<Entry>((e) => ({
          key: `e${e.id}`,
          at: e.startsAt,
          endAt: e.durationMinutes ? e.startsAt + e.durationMinutes * 60_000 : null,
          kind: 'exam',
          title: e.title,
          detail: ['Exam', e.course.code || e.course.name, e.location].filter(Boolean).join('  ·  '),
          color: e.course.color,
          onPressPath: { pathname: '/exam-form', params: { id: e.id } },
        })),
      ...assignments
        .filter((a) => a.dueAt != null && isSameDay(a.dueAt, day))
        .map<Entry>((a) => ({
          key: `a${a.id}`,
          at: a.dueAt!,
          endAt: null,
          kind: 'deadline',
          title: a.title,
          detail: `Due  ·  ${a.course.code || a.course.name}`,
          color: a.course.color,
          done: a.status === 'done',
          onPressPath: { pathname: '/assignment-form', params: { id: a.id } },
        })),
      ...sessions
        .filter((s) => isSameDay(s.startedAt, day))
        .map<Entry>((s) => {
          const c = s.courseId ? courseById.get(s.courseId) : undefined;
          return {
            key: `s${s.id}`,
            at: s.startedAt,
            endAt: s.endedAt,
            kind: 'study',
            title: s.goal || (c ? `Studied ${c.name}` : 'Study session'),
            detail: `Studied ${formatDuration(s.durationSeconds)}`,
            color: c?.color ?? null,
          };
        }),
    ].sort((a, b) => a.at - b.at);
    days.push({ day, entries });
  }
  return days;
}

/**
 * Week agenda built from class times, exams, deadlines and logged study.
 * Month view, recurring custom events and study plans arrive in Phase 5.
 */
export function CalendarScreen() {
  const router = useRouter();
  const weekStartsOn = useSetting('weekStartsOn');
  const [weekStart, setWeekStart] = useState(() => startOfWeek(Date.now(), weekStartsOn));
  const { data } = useQuery(() => loadWeek(weekStart), ['meetings', 'courses', 'exams', 'assignments', 'sessions'], [weekStart]);
  const now = useNow(60_000);
  const thisWeek = startOfWeek(now, weekStartsOn);

  return (
    <Screen
      title="Calendar"
      subtitle={`${format.dayMonth(weekStart)} – ${format.dayMonth(addDays(weekStart, 6))}`}
      actions={
        <>
          <IconButton icon={ChevronLeft} label="Previous week" onPress={() => setWeekStart((w) => addDays(w, -7))} />
          <Button label="This week" size="sm" disabled={weekStart === thisWeek} onPress={() => setWeekStart(thisWeek)} />
          <IconButton icon={ChevronRight} label="Next week" onPress={() => setWeekStart((w) => addDays(w, 7))} />
          <Button label="Exam" icon={Plus} size="sm" onPress={() => router.push('/exam-form')} />
        </>
      }
    >
      <Card padded={false}>
        {data?.map((d, i) => (
          <View key={d.day}>
            {i > 0 ? <Divider /> : null}
            <DayRow day={d.day} entries={d.entries} now={now} />
          </View>
        ))}
      </Card>
      <Text variant="caption" tone="muted" style={{ marginTop: space[3] }}>
        Month view, custom and recurring events, and exam study plans arrive in Phase 5
      </Text>
    </Screen>
  );
}

function DayRow({ day, entries, now }: { day: number; entries: Entry[]; now: number }) {
  const { colors } = useTheme();
  const router = useRouter();
  const today = isSameDay(day, now);
  return (
    <View style={styles.day}>
      <View style={styles.dayLabel}>
        <Text variant="label" tone={today ? 'accent' : 'secondary'}>
          {format.weekdayShort(day)}
        </Text>
        <Text variant="heading" tabular tone={today ? 'accent' : 'primary'}>
          {new Date(day).getDate()}
        </Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        {entries.length === 0 ? (
          <Text variant="small" tone="muted" style={{ paddingVertical: space[3] }}>
            Nothing scheduled
          </Text>
        ) : (
          entries.map((e) => (
            <PressableScale
              key={e.key}
              static
              disabled={!e.onPressPath}
              accessibilityRole={e.onPressPath ? 'button' : 'text'}
              accessibilityLabel={`${format.time(e.at)} ${e.title}, ${e.detail}`}
              onPress={() => e.onPressPath && router.push(e.onPressPath as never)}
              style={({ pressed }) => [styles.entry, { backgroundColor: pressed ? colors.raised : 'transparent', opacity: e.done ? 0.5 : 1 }]}
            >
              <Text variant="mono" tone="muted" tabular numberOfLines={1} style={{ width: 136 }}>
                {format.time(e.at)}
                {e.endAt && e.kind !== 'deadline' ? `–${format.time(e.endAt)}` : ''}
              </Text>
              {e.color ? <CourseTab color={e.color} height={30} /> : <View style={{ width: 3 }} />}
              <View style={{ flex: 1 }}>
                <Text variant="body" numberOfLines={1}>
                  {e.title}
                </Text>
                <Text
                  variant="small"
                  numberOfLines={1}
                  tone={e.kind === 'exam' ? 'warning' : e.kind === 'study' ? 'accent' : 'secondary'}
                >
                  {e.detail}
                </Text>
              </View>
            </PressableScale>
          ))
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  day: { flexDirection: 'row', gap: space[4], padding: space[4], paddingLeft: space[5] },
  dayLabel: { width: 48, alignItems: 'flex-start', paddingTop: space[1] },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 48,
    paddingHorizontal: space[2],
    borderRadius: radius.md,
  },
});
