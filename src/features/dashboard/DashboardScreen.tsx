import { useRouter } from 'expo-router';
import {
  BookOpen,
  CalendarClock,
  CalendarPlus,
  ChevronRight,
  Clock,
  FileText,
  ListTodo,
  NotebookPen,
  Pause,
  Play,
  Plus,
  Timer,
} from 'lucide-react-native';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';

import {
  Button,
  Card,
  CourseTab,
  Divider,
  EmptyState,
  PressableScale,
  Screen,
  SectionHeader,
  Text,
} from '@/components/ui';
import { AssignmentRow } from '@/features/assignments/AssignmentRow';
import { ExamRow } from '@/features/exams/ExamRow';
import { useFocusReadout } from '@/features/focus/FocusIndicator';
import { useLayout } from '@/hooks/useLayout';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useFocusStore } from '@/stores/focusStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';
import { format, formatDuration, greetingFor, startOfDay } from '@/utils/date';

import { NextStepCard } from './NextStepCard';
import { loadDashboard, loadNextSteps, NEXT_STEP_TABLES, type AgendaItem, type DashboardData } from './queries';
import { WeekChart } from './WeekChart';

export function DashboardScreen() {
  const router = useRouter();
  const { isWide, isTablet, twoColumns } = useLayout();
  const settings = useSettingsStore((s) => s.settings);
  const now = useNow(60_000);
  // Reload when the calendar day changes while the screen stays open.
  const day = startOfDay(now);
  const { data, error, reload } = useQuery(
    () => loadDashboard(settings.weekStartsOn),
    ['courses', 'meetings', 'assignments', 'exams', 'sessions', 'notebooks', 'documents', 'flashcards'],
    [settings.weekStartsOn, day],
  );
  // The hour keeps due reviews and reassessment dates current without reloading every minute.
  const hour = Math.floor(now / 3_600_000);
  const next = useQuery(() => loadNextSteps(settings.weekStartsOn), NEXT_STEP_TABLES, [settings.weekStartsOn, hour]);
  const suggestsExam = !!next.data?.steps.some((s) => s.kind === 'exam');

  const greeting = greetingFor(now);
  const title = settings.displayName.trim() ? `${greeting}, ${settings.displayName.trim()}` : greeting;

  return (
    <Screen
      eyebrow={format.fullDate(now)}
      title={title}
      actions={isTablet ? <QuickCreate /> : undefined}
    >
      {error ? (
        <Card>
          <EmptyState icon={Clock} title="Overview could not be loaded" body={error.message} action={<Button label="Retry" onPress={reload} />} />
        </Card>
      ) : !data ? null : data.courseCount === 0 ? (
        <FirstRun />
      ) : (
        <View style={{ gap: space[6] }}>
          {!isTablet ? <QuickCreate /> : null}
          <Stats data={data} goalMinutes={settings.dailyGoalMinutes} />
          <View style={[styles.columns, !isWide && styles.stack]}>
            <View style={[styles.main, { gap: space[6] }]}>
              <Section index={0}>
                <Card>
                  <SectionHeader title="Today" detail={data.agenda.length ? String(data.agenda.length) : undefined} />
                  <Agenda items={data.agenda} now={now} />
                </Card>
              </Section>
              <Section index={1}>
                <Card>
                  <SectionHeader
                    title="This week"
                    detail={formatDuration(data.weekSeconds.reduce((a, b) => a + b, 0))}
                    action={
                      <Button label="Log time" icon={Plus} size="sm" variant="ghost" onPress={() => router.push('/session-form')} />
                    }
                  />
                  <WeekChart
                    weekStart={data.weekStart}
                    seconds={data.weekSeconds}
                    todayIndex={Math.round((startOfDay(data.now) - data.weekStart) / 86_400_000)}
                    goalMinutes={settings.dailyGoalMinutes}
                  />
                </Card>
              </Section>
              <Section index={2}>
                <View style={[styles.columns, !twoColumns && styles.stack]}>
                  <Card style={styles.half}>
                    <SectionHeader
                      title="Assignments"
                      detail={data.openAssignments.length ? `${data.openAssignments.length} open` : undefined}
                      action={<Button label="Add" icon={Plus} size="sm" variant="ghost" onPress={() => router.push('/assignment-form')} />}
                    />
                    {data.openAssignments.length ? (
                      data.openAssignments.slice(0, 6).map((a, i) => (
                        <View key={a.id}>
                          {i > 0 ? <Divider inset={36} /> : null}
                          <AssignmentRow assignment={a} course={a.course} now={data.now} />
                        </View>
                      ))
                    ) : (
                      <EmptyState compact icon={ListTodo} title="Nothing due" body="Open assignments from every course appear here, soonest first." />
                    )}
                  </Card>
                  <Card style={styles.half}>
                    <SectionHeader
                      title="Exams"
                      detail={data.upcomingExams.length ? 'next 45 days' : undefined}
                      action={<Button label="Add" icon={Plus} size="sm" variant="ghost" onPress={() => router.push('/exam-form')} />}
                    />
                    {data.upcomingExams.length ? (
                      data.upcomingExams.map((e) => <ExamRow key={e.id} exam={e} course={e.course} now={data.now} />)
                    ) : (
                      <EmptyState compact icon={CalendarClock} title="No exams in the next 45 days" />
                    )}
                  </Card>
                </View>
              </Section>
            </View>

            <View style={[styles.side, { gap: space[6] }]}>
              {next.data ? (
                <Section index={0}>
                  <NextStepCard data={next.data} />
                </Section>
              ) : null}
              <Section index={1}>
                <FocusCard />
              </Section>
              <Section index={2}>
                <ContinueCard data={data} skipExam={suggestsExam} />
              </Section>
              <Section index={3}>
                <ProgressCard data={data} />
              </Section>
              <Section index={4}>
                <RecentCard data={data} />
              </Section>
            </View>
          </View>
        </View>
      )}
    </Screen>
  );
}

/** One short, staggered rise for the main blocks on first render only. */
function Section({ index, children }: { index: number; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  // Web is a development preview only; skip entrance motion there.
  const animate = !reduce && Platform.OS !== 'web';
  return (
    <Animated.View
      entering={
        animate
          ? FadeInDown.duration(320)
              .delay(index * 50)
              .withInitialValues({ opacity: 0, transform: [{ translateY: 8 }] })
          : undefined
      }
    >
      {children}
    </Animated.View>
  );
}

function Stats({ data, goalMinutes }: { data: DashboardData; goalMinutes: number }) {
  const { colors } = useTheme();
  const { isTablet } = useLayout();
  const goal = goalMinutes * 60;
  const pct = goal ? Math.min(1, data.todaySeconds / goal) : 0;
  const week = data.weekSeconds.reduce((a, b) => a + b, 0);
  return (
    <View style={[styles.stats, !isTablet && styles.statsPhone]}>
      <Card style={styles.stat}>
        <Text variant="caption" tone="muted">
          Studied today
        </Text>
        <Text variant="figure" tabular>
          {formatDuration(data.todaySeconds)}
        </Text>
        <View style={[styles.track, { backgroundColor: colors.raised }]}>
          <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: colors.primary }]} />
        </View>
        <Text variant="caption" tone="secondary" tabular>
          {Math.round(pct * 100)}% of {formatDuration(goal)} goal
        </Text>
      </Card>
      <Card style={styles.stat}>
        <Text variant="caption" tone="muted">
          This week
        </Text>
        <Text variant="figure" tabular>
          {formatDuration(week)}
        </Text>
        <Text variant="caption" tone="secondary">
          Since {format.weekday(data.weekStart)}
        </Text>
      </Card>
      <Card style={styles.stat}>
        <Text variant="caption" tone="muted">
          Due this week
        </Text>
        <Text variant="figure" tabular>
          {data.dueThisWeekCount}
        </Text>
        <Text variant="caption" tone="secondary">
          Open assignments
        </Text>
      </Card>
      <Card style={styles.stat}>
        <Text variant="caption" tone="muted">
          Flashcards due
        </Text>
        <Text variant="figure" tabular>
          {data.cardsDue}
        </Text>
        <Text variant="caption" tone="secondary">
          {data.cardsDue ? 'Ready for review' : 'Nothing due'}
        </Text>
      </Card>
    </View>
  );
}

function Agenda({ items, now }: { items: AgendaItem[]; now: number }) {
  const router = useRouter();
  const { colors } = useTheme();
  if (!items.length) {
    return (
      <EmptyState
        compact
        icon={CalendarClock}
        title="Nothing scheduled today"
        body="Class times, exams and deadlines for today show up here."
      />
    );
  }
  return (
    <View>
      {items.map((item, i) => {
        const past = (item.endAt ?? item.at) < now;
        const live = item.kind !== 'deadline' && item.at <= now && (item.endAt ?? item.at) > now;
        return (
          <View key={item.key}>
            {i > 0 ? <Divider inset={72} /> : null}
            <PressableScale
              static
              accessibilityRole="button"
              accessibilityLabel={`${format.time(item.at)} ${item.title}, ${item.detail}`}
              onPress={() => router.push(`/courses/${item.courseId}`)}
              style={({ pressed }) => [styles.agendaRow, { backgroundColor: pressed ? colors.raised : 'transparent', opacity: past || item.done ? 0.5 : 1 }]}
            >
              <Text variant="mono" tone={live ? 'accent' : 'muted'} tabular style={styles.agendaTime}>
                {format.time(item.at)}
              </Text>
              <CourseTab color={item.courseColor} height={36} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="body" numberOfLines={1}>
                  {item.title}
                </Text>
                <Text variant="small" tone={item.kind === 'exam' ? 'warning' : 'secondary'} numberOfLines={1}>
                  {item.kind === 'exam' ? `Exam  ·  ${item.detail}` : item.detail}
                </Text>
              </View>
              {live ? (
                <Text variant="caption" tone="accent">
                  Now
                </Text>
              ) : null}
            </PressableScale>
          </View>
        );
      })}
    </View>
  );
}

function FocusCard() {
  const router = useRouter();
  const readout = useFocusReadout();
  const pause = useFocusStore((s) => s.pause);
  const resume = useFocusStore((s) => s.resume);

  if (!readout) {
    return (
      <Card>
        <SectionHeader title="Focus" />
        <Text variant="small" tone="secondary" style={{ marginBottom: space[4] }}>
          Timed study blocks are logged automatically and count toward your daily goal.
        </Text>
        <Button label="Start a focus block" icon={Timer} variant="primary" onPress={() => router.navigate('/focus')} />
      </Card>
    );
  }
  return (
    <Card>
      <SectionHeader title={readout.label} detail={readout.paused ? 'paused' : 'running'} />
      <Text variant="display" tabular accessibilityLiveRegion="none">
        {readout.clock}
      </Text>
      {readout.active.goal ? (
        <Text variant="small" tone="secondary" numberOfLines={2} style={{ marginTop: space[1] }}>
          {readout.active.goal}
        </Text>
      ) : null}
      <View style={styles.row}>
        <Button
          label={readout.paused ? 'Resume' : 'Pause'}
          icon={readout.paused ? Play : Pause}
          onPress={() => (readout.paused ? resume() : pause())}
        />
        <Button label="Open" variant="ghost" onPress={() => router.navigate('/focus')} />
      </View>
    </Card>
  );
}

function ContinueCard({ data, skipExam }: { data: DashboardData; skipExam: boolean }) {
  const router = useRouter();
  const start = useFocusStore((s) => s.start);
  const active = useFocusStore((s) => s.active);
  const focusDefaults = useSettingsStore((s) => s.settings.focus);

  const shortcuts: { key: string; title: string; detail: string; color: string | null; onPress: () => void }[] = [];
  const last = data.lastSession;
  if (last?.courseId && !active) {
    shortcuts.push({
      key: 'last',
      title: `Focus on ${last.courseName ?? 'last course'}`,
      detail: last.goal ? `Last goal: ${last.goal}` : `Last session ${format.shortDate(last.startedAt)}`,
      color: last.courseColor,
      onPress: async () => {
        await start({ mode: 'pomodoro', courseId: last.courseId, goal: last.goal, config: focusDefaults });
        router.navigate('/focus');
      },
    });
  }
  const exam = data.upcomingExams[0];
  if (exam && !skipExam) {
    shortcuts.push({
      key: 'exam',
      title: `Prepare for ${exam.title}`,
      detail: `${exam.course.code || exam.course.name}  ·  ${format.shortDate(exam.startsAt)}`,
      color: exam.course.color,
      onPress: () => router.push(`/courses/${exam.courseId}`),
    });
  }
  const nextDue = data.openAssignments.find((a) => a.dueAt != null);
  if (nextDue) {
    shortcuts.push({
      key: 'due',
      title: nextDue.title,
      detail: `Next deadline  ·  ${nextDue.course.code || nextDue.course.name}`,
      color: nextDue.course.color,
      onPress: () => router.push({ pathname: '/assignment-form', params: { id: nextDue.id } }),
    });
  }

  return (
    <Card>
      <SectionHeader title="Continue studying" />
      {shortcuts.length ? (
        shortcuts.map((s, i) => (
          <View key={s.key}>
            {i > 0 ? <Divider /> : null}
            <ShortcutRow title={s.title} detail={s.detail} color={s.color} onPress={s.onPress} />
          </View>
        ))
      ) : (
        <Text variant="small" tone="muted">
          Shortcuts appear once you have logged study time, deadlines or exams.
        </Text>
      )}
    </Card>
  );
}

function ShortcutRow({ title, detail, color, onPress }: { title: string; detail: string; color: string | null; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      static
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${detail}`}
      onPress={onPress}
      style={({ pressed }) => [styles.shortcut, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
    >
      {color ? <CourseTab color={color} height={32} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="body" numberOfLines={1}>
          {title}
        </Text>
        <Text variant="small" tone="secondary" numberOfLines={1}>
          {detail}
        </Text>
      </View>
      <ChevronRight size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
    </PressableScale>
  );
}

function ProgressCard({ data }: { data: DashboardData }) {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <Card>
      <SectionHeader title="Course progress" />
      {data.progress.length ? (
        <View style={{ gap: space[4] }}>
          {data.progress.map((p) => (
            <PressableScale
              key={p.courseId}
              static
              accessibilityRole="button"
              accessibilityLabel={`${p.name}: ${p.done} of ${p.total} assignments done`}
              onPress={() => router.push(`/courses/${p.courseId}`)}
              style={{ gap: space[2] }}
            >
              <View style={styles.progressHead}>
                <Text variant="small" numberOfLines={1} style={{ flex: 1 }}>
                  {p.code || p.name}
                </Text>
                <Text variant="mono" tone="muted" tabular>
                  {p.done}/{p.total}
                </Text>
              </View>
              <View style={[styles.track, { backgroundColor: colors.raised }]}>
                <View style={[styles.fill, { width: `${(p.done / p.total) * 100}%`, backgroundColor: p.color }]} />
              </View>
            </PressableScale>
          ))}
          <Text variant="caption" tone="muted">
            Completed assignments out of all assignments added
          </Text>
        </View>
      ) : (
        <Text variant="small" tone="muted">
          Progress appears once courses have assignments.
        </Text>
      )}
    </Card>
  );
}

function RecentCard({ data }: { data: DashboardData }) {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <Card>
      <SectionHeader title="Recently opened" />
      {data.recent.length ? (
        data.recent.map((r) => {
          const Icon = r.kind === 'notebook' ? NotebookPen : FileText;
          return (
            <PressableScale
              key={`${r.kind}-${r.id}`}
              static
              accessibilityRole="button"
              accessibilityLabel={`Open ${r.title}`}
              onPress={() => router.push(`/${r.kind}/${r.id}`)}
              style={({ pressed }) => [styles.recentRow, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
            >
              {r.courseColor ? <CourseTab color={r.courseColor} height={24} /> : null}
              <Icon size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
              <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
                {r.title}
              </Text>
              <Text variant="mono" tone="muted">
                {format.dayMonth(r.openedAt)}
              </Text>
            </PressableScale>
          );
        })
      ) : (
        <Text variant="small" tone="muted">
          Notebooks and documents you open will be listed here.
        </Text>
      )}
    </Card>
  );
}

function QuickCreate() {
  const router = useRouter();
  return (
    <View style={styles.quick}>
      <Button label="Assignment" icon={Plus} size="sm" onPress={() => router.push('/assignment-form')} />
      <Button label="Exam" icon={CalendarPlus} size="sm" onPress={() => router.push('/exam-form')} />
      <Button label="Course" icon={BookOpen} size="sm" onPress={() => router.push('/course-form')} />
    </View>
  );
}

function FirstRun() {
  const router = useRouter();
  return (
    <Card style={{ maxWidth: 720 }}>
      <EmptyState
        icon={BookOpen}
        title="Start with your courses"
        body="Overview fills itself from what you add: class times, deadlines, exams and the study time you log. Nothing here is sample data."
        action={<Button label="Add your first course" icon={Plus} variant="primary" onPress={() => router.push('/course-form')} />}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', gap: space[6], alignItems: 'flex-start' },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  main: { flex: 2, minWidth: 0, alignSelf: 'stretch' },
  side: { flex: 1, minWidth: 0, alignSelf: 'stretch' },
  half: { flex: 1, minWidth: 0, alignSelf: 'stretch' },
  stats: { flexDirection: 'row', gap: space[4] },
  statsPhone: { flexWrap: 'wrap' },
  stat: { flex: 1, minWidth: 150, gap: space[2] },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  agendaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 56,
    paddingVertical: space[2],
    paddingHorizontal: space[2],
    marginHorizontal: -space[2],
    borderRadius: radius.md,
  },
  agendaTime: { width: 56 },
  row: { flexDirection: 'row', gap: space[2], marginTop: space[4] },
  shortcut: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 52,
    paddingHorizontal: space[2],
    marginHorizontal: -space[2],
    borderRadius: radius.md,
  },
  progressHead: { flexDirection: 'row', alignItems: 'baseline', gap: space[2] },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 44, paddingHorizontal: space[2], marginHorizontal: -space[2], borderRadius: radius.md },
  quick: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },
});
