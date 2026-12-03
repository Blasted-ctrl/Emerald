import { useRouter } from 'expo-router';
import { ChartColumn, ClipboardCheck, Clock, Layers, Plus } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import {
  Button,
  Card,
  CourseTab,
  Divider,
  Dot,
  EmptyState,
  PressableScale,
  Screen,
  SectionHeader,
  SegmentedControl,
  Text,
} from '@/components/ui';
import { db } from '@/database/client';
import { analyticsRepo } from '@/database/repositories/analytics';
import { coursesRepo } from '@/database/repositories/courses';
import { useLayout } from '@/hooks/useLayout';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { Course } from '@/types/models';
import { addDays, calendarDaysBetween, format, formatDuration, startOfDay, startOfWeek } from '@/utils/date';

import { bucketLabel, Heatmap, Meter, ScoreTrend, StageBar, StudyBars } from './charts';
import { describeDelta, formatSignedDuration, MIN_TOPIC_ANSWERS, type Period } from './metrics';
import { loadAnalytics, type AnalyticsData } from './queries';

const pct = (r: number) => `${Math.round(r * 100)}%`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function rangeText(data: AnalyticsData): string {
  const { range, period } = data.window;
  const last = addDays(range.to, -1);
  if (period === 'all') return `Since ${format.dayMonth(range.from)} ${new Date(range.from).getFullYear()}`;
  if (range.from === last) return format.dayMonth(range.from);
  return `${format.dayMonth(range.from)} – ${format.dayMonth(last)}`;
}

export function AnalyticsScreen() {
  const settings = useSettingsStore((s) => s.settings);
  const { isTablet, isWide } = useLayout();
  const [period, setPeriod] = useState<Period>('week');
  const [courseId, setCourseId] = useState<string | null>(null);
  const now = useNow(60_000);
  // Re-read when the calendar day changes while the screen stays open.
  const day = startOfDay(now);

  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const semester = useQuery(
    () => analyticsRepo.semesterFor(db(), now, settings.currentSemesterId),
    ['semesters'],
    [settings.currentSemesterId, day],
  );
  // A filter on a course that was since archived or deleted falls back to all courses.
  const activeCourseId = courseId && courses.data?.some((c) => c.id === courseId) ? courseId : null;

  const { data, error, reload } = useQuery(
    () =>
      loadAnalytics(db(), {
        period,
        courseId: activeCourseId,
        weekStartsOn: settings.weekStartsOn,
        dailyGoalMinutes: settings.dailyGoalMinutes,
        weeklyGoalMinutes: settings.weeklyGoalMinutes,
        currentSemesterId: settings.currentSemesterId,
      }),
    ['sessions', 'courses', 'flashcards', 'practice', 'assignments', 'exams', 'semesters'],
    [
      period,
      activeCourseId,
      settings.weekStartsOn,
      settings.dailyGoalMinutes,
      settings.weeklyGoalMinutes,
      settings.currentSemesterId,
      day,
    ],
  );

  const periods: { value: Period; label: string }[] = [
    { value: 'week', label: 'Week' },
    { value: 'month', label: 'Month' },
    { value: 'term', label: semester.data ? 'Semester' : '90 days' },
    { value: 'all', label: 'All' },
  ];

  const controls = (
    <View style={styles.controls}>
      <View style={[styles.periodRow, !isTablet && styles.periodPhone]}>
        <View style={isTablet ? { width: 420 } : { width: '100%' }}>
          <SegmentedControl options={periods} value={period} onChange={setPeriod} accessibilityLabel="Period" />
        </View>
        {data ? (
          <Text variant="mono" tone="muted" tabular>
            {rangeText(data)}
          </Text>
        ) : null}
      </View>
      {courses.data && courses.data.length > 0 ? (
        <CourseFilter courses={courses.data} value={activeCourseId} onChange={setCourseId} />
      ) : null}
    </View>
  );

  const filteredName = activeCourseId ? courses.data?.find((c) => c.id === activeCourseId)?.name : null;

  return (
    <Screen title="Analytics" subtitle={filteredName ? `Showing ${filteredName}` : undefined}>
      <View style={{ gap: space[6] }}>
        {controls}
        {error ? (
          <Card>
            <EmptyState
              icon={ChartColumn}
              title="Analytics could not be loaded"
              body={error.message}
              action={<Button label="Retry" onPress={reload} />}
            />
          </Card>
        ) : !data ? null : (
          <Layout
            wide={isWide}
            tablet={isTablet}
            lead={<StudyTimeCard key="study" data={data} goalMinutes={settings.dailyGoalMinutes} weeklyGoalMinutes={settings.weeklyGoalMinutes} />}
            left={[
              <ConsistencyCard key="consistency" data={data} weekStartsOn={settings.weekStartsOn} filtered={!!activeCourseId} />,
              <PracticeCard key="practice" data={data} />,
            ]}
            right={[
              <CoursesCard key="courses" data={data} selectedId={activeCourseId} />,
              <FlashcardsCard key="flashcards" data={data} />,
              <WorkloadCard key="workload" data={data} weekStartsOn={settings.weekStartsOn} />,
            ]}
          />
        )}
      </View>
    </Screen>
  );
}

/**
 * Wide tablet: the study chart leads the main column, smaller cards sit in a
 * side column. Narrow tablet: the study chart spans the width above two equal
 * columns. Phone: one column.
 */
function Layout({ wide, tablet, lead, left, right }: { wide: boolean; tablet: boolean; lead: ReactNode; left: ReactNode[]; right: ReactNode[] }) {
  if (!tablet) {
    return <View style={styles.stack}>{[lead, ...left.slice(0, 1), ...right, ...left.slice(1)]}</View>;
  }
  if (wide) {
    return (
      <View style={styles.columns}>
        <View style={[styles.stack, { flex: 3 }]}>
          {lead}
          {left}
        </View>
        <View style={[styles.stack, { flex: 2 }]}>{right}</View>
      </View>
    );
  }
  return (
    <View style={styles.stack}>
      {lead}
      <View style={styles.columns}>
        <View style={[styles.stack, { flex: 1 }]}>{left}</View>
        <View style={[styles.stack, { flex: 1 }]}>{right}</View>
      </View>
    </View>
  );
}

function CourseFilter({ courses, value, onChange }: { courses: Course[]; value: string | null; onChange: (id: string | null) => void }) {
  const options: { id: string | null; label: string; color: string | null }[] = [
    { id: null, label: 'All courses', color: null },
    ...courses.map((c) => ({ id: c.id, label: c.code || c.name, color: c.color })),
  ];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.chips}
      accessibilityRole="radiogroup"
      accessibilityLabel="Course"
    >
      {options.map((o) => (
        <Chip key={o.id ?? 'all'} label={o.label} color={o.color} selected={o.id === value} onPress={() => onChange(o.id)} />
      ))}
    </ScrollView>
  );
}

function Chip({ label, color, selected, onPress }: { label: string; color: string | null; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      static
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? colors.accentSoft : pressed ? colors.pressed : colors.raised,
          borderColor: selected ? colors.accent : colors.hairline,
        },
      ]}
    >
      {color ? <Dot color={color} /> : null}
      <Text variant="label" tone={selected ? 'accent' : 'secondary'} numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <View style={styles.stat}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="title" tabular style={styles.statValue}>
        {value}
      </Text>
      {detail ? (
        <Text variant="caption" tone="secondary" tabular>
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

function StudyTimeCard({ data, goalMinutes, weeklyGoalMinutes }: { data: AnalyticsData; goalMinutes: number; weeklyGoalMinutes: number }) {
  const router = useRouter();
  const { isTablet } = useLayout();
  const { study, window: w, consistency } = data;

  if (!consistency.everStudied) {
    return (
      <Card>
        <SectionHeader title="Study time" detail={w.label} />
        <EmptyState
          icon={Clock}
          title="No study sessions logged yet"
          body="Focus blocks are logged automatically, and you can add time by hand. Charts here are built only from those sessions."
          action={<Button label="Log time" icon={Plus} onPress={() => router.push('/session-form')} />}
        />
      </Card>
    );
  }

  const delta = study.delta;
  const goalForBucket =
    w.bucket === 'day' && goalMinutes > 0
      ? { seconds: goalMinutes * 60, label: `Daily goal ${formatDuration(goalMinutes * 60)}` }
      : w.bucket === 'week' && weeklyGoalMinutes > 0
        ? { seconds: weeklyGoalMinutes * 60, label: `Weekly goal ${formatDuration(weeklyGoalMinutes * 60)}` }
        : null;
  const peak = study.buckets.reduce((best, b) => (b.seconds > (best?.seconds ?? 0) ? b : best), null as (typeof study.buckets)[number] | null);
  const summary = `Study time, ${w.label.toLowerCase()}: ${formatDuration(study.total)} in total${
    peak ? `, most on ${bucketLabel(peak.start, w.bucket, study.buckets.length)} with ${formatDuration(peak.seconds)}` : ''
  }.${goalForBucket ? ` ${goalForBucket.label}.` : ''}`;
  const average = w.elapsedDays > 0 ? study.total / w.elapsedDays : 0;
  const weekly = study.weeklyGoal;

  return (
    <Card>
      <SectionHeader title="Study time" detail={w.label} />
      <View style={[styles.headline, !isTablet && styles.headlinePhone]}>
        <View style={{ gap: space[1], minWidth: 160 }}>
          <Text variant="figure" tabular>
            {formatDuration(study.total)}
          </Text>
          {delta ? (
            <Text
              variant="small"
              tone="secondary"
              tabular
              accessibilityLabel={`${describeDelta(delta.diff)} than ${w.previousLabel}`}
            >
              {formatSignedDuration(delta.diff)} vs {w.previousLabel}
            </Text>
          ) : (
            <Text variant="small" tone="secondary">
              Across {plural(w.elapsedDays, 'day')} of history
            </Text>
          )}
        </View>
        <View style={styles.statRow}>
          <Stat label="Daily average" value={formatDuration(average)} detail={`over ${plural(w.elapsedDays, 'day')}`} />
          {study.goalDays ? (
            <Stat
              label="Daily goal met"
              value={`${study.goalDays.met}/${study.goalDays.days}`}
              detail={`days at ${formatDuration(goalMinutes * 60)}+`}
            />
          ) : null}
          {weekly && weekly.thisWeek != null ? (
            <View style={[styles.stat, { minWidth: 150 }]}>
              <Text variant="caption" tone="muted">
                Weekly goal
              </Text>
              <Text variant="title" tabular style={styles.statValue}>
                {pct(Math.min(1, weekly.thisWeek / weekly.goalSeconds))}
              </Text>
              <Meter value={weekly.thisWeek / weekly.goalSeconds} />
              <Text variant="caption" tone="secondary" tabular>
                {formatDuration(weekly.thisWeek)} of {formatDuration(weekly.goalSeconds)} this week
              </Text>
            </View>
          ) : null}
        </View>
      </View>
      <View style={{ marginTop: space[5] }}>
        {study.total > 0 ? (
          <StudyBars
            buckets={study.buckets}
            bucket={w.bucket}
            now={data.now}
            goalSeconds={goalForBucket?.seconds ?? null}
            goalLabel={goalForBucket?.label ?? null}
            summary={summary}
          />
        ) : (
          <EmptyState compact icon={Clock} title={`No study time logged ${w.period === 'term' ? 'in this span' : `this ${w.period}`}`} />
        )}
      </View>
      <View style={{ gap: space[1], marginTop: space[3] }}>
        {delta && w.elapsedDays < w.days ? (
          <Text variant="caption" tone="muted">
            Compared with the first {plural(w.elapsedDays, 'day')} of {w.previousLabel}.
          </Text>
        ) : null}
        {weekly && w.period !== 'week' && weekly.completeWeeks > 0 ? (
          <Text variant="caption" tone="muted" tabular>
            Weekly goal reached in {weekly.weeksMet} of {plural(weekly.completeWeeks, 'complete week')}.
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

function CoursesCard({ data, selectedId }: { data: AnalyticsData; selectedId: string | null }) {
  const { colors } = useTheme();
  const items = data.courses.items;
  return (
    <Card>
      <SectionHeader title="Per course" detail={selectedId ? 'all courses' : undefined} />
      {items.length ? (
        <View style={{ gap: space[4] }}>
          {items.map((c) => {
            const color = c.color ?? colors.chartMuted;
            const name = c.courseId ? (c.name ?? 'Deleted course') : 'No course';
            const dim = selectedId != null && c.courseId !== selectedId;
            return (
              <View
                key={c.courseId ?? 'none'}
                accessible
                accessibilityLabel={`${name}: ${formatDuration(c.seconds)}, ${pct(c.share)} of study time`}
                style={[styles.courseRow, dim && { opacity: 0.55 }]}
              >
                <CourseTab color={color} height={34} />
                <View style={{ flex: 1, gap: space[2] }}>
                  <View style={styles.courseHead}>
                    <Text variant="small" numberOfLines={1} style={{ flex: 1 }}>
                      {c.code || name}
                      {c.archived ? (
                        <Text variant="caption" tone="muted">
                          {'  archived'}
                        </Text>
                      ) : null}
                    </Text>
                    <Text variant="mono" tabular>
                      {formatDuration(c.seconds)}
                    </Text>
                    <Text variant="mono" tone="muted" tabular style={styles.share}>
                      {pct(c.share)}
                    </Text>
                  </View>
                  <Meter value={c.share} color={color} />
                </View>
              </View>
            );
          })}
        </View>
      ) : (
        <Text variant="small" tone="muted">
          No study time logged {data.window.period === 'all' ? 'yet' : 'in this period'}.
        </Text>
      )}
    </Card>
  );
}

function ConsistencyCard({ data, weekStartsOn, filtered }: { data: AnalyticsData; weekStartsOn: 0 | 1; filtered: boolean }) {
  const c = data.consistency;
  const cells = c.heatmap.flatMap((col) => col.cells).filter((d) => !d.future);
  const studied = cells.filter((d) => d.seconds > 0).length;
  const atGoal = cells.filter((d) => d.level === 4).length;
  const summary = `Last 12 weeks: studied on ${studied} of ${cells.length} days, ${atGoal} of them at the daily goal.`;
  const today = startOfDay(data.now);
  const sinceLast = c.lastActive != null ? calendarDaysBetween(c.lastActive, today) : null;
  return (
    <Card>
      <SectionHeader title="Consistency" detail={filtered ? 'this course' : undefined} />
      {c.everStudied ? (
        <>
          <View style={styles.statRow}>
            <Stat
              label="Current streak"
              value={plural(c.current, 'day')}
              detail={
                c.current === 0
                  ? sinceLast != null
                    ? `last studied ${sinceLast === 1 ? 'yesterday' : `${sinceLast} days ago`}`
                    : undefined
                  : sinceLast === 1
                    ? 'study today to extend it'
                    : 'including today'
              }
            />
            <Stat label="Longest streak" value={plural(c.longest, 'day')} />
            <Stat label="Active days" value={`${c.activeDays}/${c.elapsedDays}`} detail={data.window.label.toLowerCase()} />
          </View>
          <View style={{ marginTop: space[5] }}>
            <Text variant="caption" tone="muted" style={{ marginBottom: space[2] }}>
              Last 12 weeks
            </Text>
            <Heatmap columns={c.heatmap} weekStartsOn={weekStartsOn} summary={summary} />
          </View>
        </>
      ) : (
        <Text variant="small" tone="muted">
          Streaks and the activity calendar start with your first logged study session.
        </Text>
      )}
    </Card>
  );
}

function FlashcardsCard({ data }: { data: AnalyticsData }) {
  const f = data.flashcards;
  if (f.totalCards === 0 && f.reviews === 0 && f.suspended === 0) {
    return (
      <Card>
        <SectionHeader title="Flashcards" />
        <EmptyState compact icon={Layers} title="No flashcards yet" body="Review counts, recall and card stages appear once you study a deck." />
      </Card>
    );
  }
  const segments = [
    { key: 'new', label: 'New', count: f.stages.fresh, level: 0 as const },
    { key: 'learning', label: 'Learning', count: f.stages.learning, level: 1 as const },
    { key: 'young', label: 'Young', count: f.stages.young, level: 2 as const },
    { key: 'mastered', label: 'Mastered', count: f.stages.mastered, level: 4 as const },
  ];
  return (
    <Card>
      <SectionHeader title="Flashcards" detail={data.window.label.toLowerCase()} />
      <View style={styles.statRow}>
        <Stat label="Reviews" value={String(f.reviews)} />
        <Stat
          label="Recall"
          value={f.recall != null ? pct(f.recall) : '–'}
          detail={f.recall != null ? `of ${plural(f.matureReviews, 'review')} of learned cards` : 'no reviews of learned cards yet'}
        />
      </View>
      <View style={{ marginTop: space[5], gap: space[2] }}>
        <Text variant="caption" tone="muted">
          Cards by stage now{f.suspended ? `  ·  ${f.suspended} suspended not shown` : ''}
        </Text>
        <StageBar
          segments={segments}
          summary={`Cards by stage: ${segments.map((s) => `${s.count} ${s.label.toLowerCase()}`).join(', ')}.`}
        />
      </View>
      <Text variant="caption" tone="muted" style={{ marginTop: space[3] }}>
        Recall is the share of reviews of learned cards not rated Again. Mastered means a stability of 21 days or more.
      </Text>
    </Card>
  );
}

function PracticeCard({ data }: { data: AnalyticsData }) {
  const p = data.practice;
  const hasAny = p.attempts > 0 || p.awaitingGrading > 0;
  const trendSummary = `Scores of the last ${plural(p.trend.length, 'attempt')}: ${p.trend.map((t) => pct(t.ratio)).join(', ')}.`;
  return (
    <Card>
      <SectionHeader title="Practice exams" detail={data.window.label.toLowerCase()} />
      {!hasAny ? (
        <EmptyState
          compact
          icon={ClipboardCheck}
          title={data.window.period === 'all' ? 'No practice exams submitted yet' : 'No practice exams submitted in this period'}
          body="Scores and topic strengths come from submitted, graded attempts."
        />
      ) : (
        <>
          <View style={styles.statRow}>
            <Stat label="Attempts" value={String(p.attempts)} detail={p.awaitingGrading ? `${p.awaitingGrading} awaiting grading` : undefined} />
            <Stat label="Average" value={p.average != null ? pct(p.average) : '–'} />
            <Stat label="Best" value={p.best != null ? pct(p.best) : '–'} />
          </View>
          {p.trend.length ? (
            <View style={{ marginTop: space[4] }}>
              <Text variant="caption" tone="muted" style={{ marginBottom: space[2] }}>
                {p.trend.length > 1 ? `Last ${p.trend.length} graded attempts, oldest first` : 'One graded attempt'}
              </Text>
              <ScoreTrend points={p.trend} summary={trendSummary} />
            </View>
          ) : null}
        </>
      )}
      <View style={{ marginTop: space[4], gap: space[3] }}>
        {p.strong.length ? (
          <View style={[styles.topicCols]}>
            <TopicList title="Strongest" topics={p.strong} />
            <TopicList title="Weakest" topics={p.weak} />
          </View>
        ) : p.eligibleTopics.length === 1 ? (
          <TopicList title="Topic" topics={p.eligibleTopics} />
        ) : null}
        {hasAny ? (
          <Text variant="caption" tone="muted">
            {p.eligibleTopics.length
              ? `Topics with at least ${MIN_TOPIC_ANSWERS} graded answers in this period, scored by points earned.`
              : `No topic has ${MIN_TOPIC_ANSWERS} graded answers in this period yet, so none is ranked.`}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

function TopicList({ title, topics }: { title: string; topics: { topic: string; answered: number; accuracy: number }[] }) {
  return (
    <View style={{ flex: 1, minWidth: 180, gap: space[2] }}>
      <Text variant="caption" tone="muted">
        {title}
      </Text>
      {topics.map((t) => (
        <View
          key={t.topic}
          style={styles.topicRow}
          accessible
          accessibilityLabel={`${t.topic}: ${pct(t.accuracy)} from ${plural(t.answered, 'answer')}`}
        >
          <Text variant="small" numberOfLines={1} style={{ flex: 1 }}>
            {t.topic}
          </Text>
          <Text variant="mono" tabular>
            {pct(t.accuracy)}
          </Text>
          <Text variant="mono" tone="muted" tabular style={styles.share}>
            n={t.answered}
          </Text>
        </View>
      ))}
    </View>
  );
}

function WorkloadCard({ data, weekStartsOn }: { data: AnalyticsData; weekStartsOn: 0 | 1 }) {
  const router = useRouter();
  const { colors } = useTheme();
  const w = data.workload;
  const thisWeek = startOfWeek(data.now, weekStartsOn);
  const weekName = (start: number) =>
    start === thisWeek ? 'This week' : start === addDays(thisWeek, 7) ? 'Next week' : `Week of ${format.dayMonth(start)}`;
  const peak = Math.max(1, ...w.weeks.map((x) => (x.assignments ?? 0) + x.exams));
  const nothing = !w.assignments.length && !w.exams.length;

  return (
    <Card>
      <SectionHeader title="Workload ahead" detail={nothing ? undefined : `${w.assignments.length + w.exams.length}`} />
      {nothing ? (
        <Text variant="small" tone="muted">
          No open assignments due in the next 14 days and no exams in the next 30 days.
        </Text>
      ) : (
        <View>
          <View style={styles.workHead}>
            <Text variant="caption" tone="muted" style={{ flex: 1 }}>
              Week
            </Text>
            <Text variant="caption" tone="muted" style={styles.workCol}>
              Due
            </Text>
            <Text variant="caption" tone="muted" style={styles.workCol}>
              Exams
            </Text>
          </View>
          {w.weeks.map((x, i) => (
            <View key={x.weekStart}>
              {i > 0 ? <Divider /> : null}
              <View
                style={styles.workRow}
                accessible
                accessibilityLabel={`${weekName(x.weekStart)}: ${
                  x.assignments == null ? 'assignments not counted this far ahead' : plural(x.assignments, 'assignment')
                }, ${plural(x.exams, 'exam')}`}
              >
                <View style={{ flex: 1, gap: space[1] }}>
                  <Text variant="small">{weekName(x.weekStart)}</Text>
                  <View style={[styles.loadBar, { width: `${(((x.assignments ?? 0) + x.exams) / peak) * 100}%` }]}>
                    {x.assignments ? <View style={{ flex: x.assignments, backgroundColor: colors.chartMuted }} /> : null}
                    {x.exams ? <View style={{ flex: x.exams, backgroundColor: colors.primary }} /> : null}
                  </View>
                </View>
                <Text variant="mono" tabular tone={x.assignments == null ? 'muted' : 'primary'} style={styles.workCol}>
                  {x.assignments == null ? '–' : x.assignments}
                </Text>
                <Text variant="mono" tabular tone={x.exams ? 'accent' : 'primary'} style={styles.workCol}>
                  {x.exams}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}
      {w.exams.length ? (
        <View style={{ marginTop: space[4], gap: space[1] }}>
          {w.exams.slice(0, 3).map((e) => (
            <PressableScale
              key={e.id}
              static
              accessibilityRole="button"
              accessibilityLabel={`${e.title}, ${e.courseName}, ${format.shortDate(e.at)}`}
              onPress={() => router.push(`/courses/${e.courseId}`)}
              style={({ pressed }) => [styles.examRow, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
            >
              <CourseTab color={e.courseColor} height={28} />
              <Text variant="small" numberOfLines={1} style={{ flex: 1 }}>
                {e.title}
              </Text>
              <Text variant="mono" tone="muted" tabular>
                {format.dayMonth(e.at)}
              </Text>
            </PressableScale>
          ))}
        </View>
      ) : null}
      <View style={{ gap: space[1], marginTop: space[3] }}>
        {w.overdue ? (
          <Text variant="caption" tone="warning">
            {plural(w.overdue, 'open assignment')} past due
          </Text>
        ) : null}
        {w.undated ? (
          <Text variant="caption" tone="muted">
            {plural(w.undated, 'open assignment')} without a due date not counted
          </Text>
        ) : null}
        {!nothing ? (
          <Text variant="caption" tone="muted">
            Due counts the next 14 days; exams the next 30.
          </Text>
        ) : null}
      </View>
    </Card>
  );
}


const styles = StyleSheet.create({
  controls: { gap: space[3] },
  periodRow: { flexDirection: 'row', alignItems: 'center', gap: space[4], flexWrap: 'wrap' },
  periodPhone: { flexDirection: 'column', alignItems: 'stretch', gap: space[2] },
  chips: { gap: space[2], paddingRight: space[4] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    height: 36,
    paddingHorizontal: space[3],
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 220,
  },
  columns: { flexDirection: 'row', gap: space[6], alignItems: 'flex-start' },
  stack: { gap: space[6], minWidth: 0, alignSelf: 'stretch' },
  headline: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space[6], flexWrap: 'wrap' },
  headlinePhone: { flexDirection: 'column', gap: space[4] },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[6], rowGap: space[4] },
  stat: { gap: 2, minWidth: 96 },
  statValue: { fontVariant: ['tabular-nums'] },
  courseRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  courseHead: { flexDirection: 'row', alignItems: 'baseline', gap: space[3] },
  share: { minWidth: 40, textAlign: 'right' },
  topicCols: { flexDirection: 'row', flexWrap: 'wrap', gap: space[5] },
  topicRow: { flexDirection: 'row', alignItems: 'baseline', gap: space[3] },
  workHead: { flexDirection: 'row', gap: space[3], paddingBottom: space[2] },
  workRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 48, paddingVertical: space[2] },
  workCol: { width: 48, textAlign: 'right' },
  loadBar: { flexDirection: 'row', height: 4, borderRadius: 2, overflow: 'hidden', gap: 2, minWidth: 0 },
  examRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 44,
    paddingHorizontal: space[2],
    marginHorizontal: -space[2],
    borderRadius: radius.md,
  },
});
