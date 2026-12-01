import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Archive,
  ArchiveX,
  CalendarClock,
  ClipboardCheck,
  FileText,
  FileUp,
  ListTodo,
  NotebookPen,
  Pencil,
  Plus,
  Sparkles,
  X,
} from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import {
  Button,
  Card,
  CourseTab,
  Divider,
  EmptyState,
  IconButton,
  Meta,
  Screen,
  SectionHeader,
  TabStrip,
  Text,
} from '@/components/ui';
import { db } from '@/database/client';
import { assignmentsRepo } from '@/database/repositories/assignments';
import { coursesRepo } from '@/database/repositories/courses';
import { examsRepo } from '@/database/repositories/exams';
import { libraryRepo } from '@/database/repositories/library';
import { semestersRepo } from '@/database/repositories/semesters';
import { studySessionsRepo } from '@/database/repositories/studySessions';
import { documentsRepo } from '@/database/repositories/documents';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { AssignmentRow } from '@/features/assignments/AssignmentRow';
import { DocumentList, useImportPdfs } from '@/features/documents/DocumentsScreen';
import { NotebookGrid } from '@/features/notebooks/NotebooksScreen';
import { pdfSupported } from '@/services/documents';
import { ExamRow } from '@/features/exams/ExamRow';
import { useLayout } from '@/hooks/useLayout';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError } from '@/stores/overlayStore';
import { useSetting } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, radius, space } from '@/theme/tokens';
import type { CourseMeeting, Topic } from '@/types/models';
import { calendarDaysBetween, format, formatDuration, formatMinutes, startOfWeek, weekdayNames } from '@/utils/date';

import { setCourseArchived } from './actions';

type Tab = 'overview' | 'notes' | 'documents' | 'tasks' | 'practice' | 'tutor';

async function loadWorkspace(id: string, weekStartsOn: 0 | 1) {
  const course = await coursesRepo.get(db(), id);
  if (!course) return null;
  const weekStart = startOfWeek(Date.now(), weekStartsOn);
  const [meetings, topics, assignments, exams, counts, semesters, weekly, allTime] = await Promise.all([
    coursesRepo.listMeetings(db(), id),
    coursesRepo.listTopics(db(), id),
    assignmentsRepo.listForCourse(db(), id),
    examsRepo.listForCourse(db(), id),
    libraryRepo.countsForCourse(db(), id),
    semestersRepo.list(db()),
    studySessionsRepo.secondsByCourse(db(), weekStart, Date.now() + 1),
    studySessionsRepo.secondsByCourse(db(), 0, Date.now() + 1),
  ]);
  return {
    course,
    meetings,
    topics,
    assignments,
    exams,
    counts,
    semesterName: semesters.find((s) => s.id === course.semesterId)?.name ?? null,
    secondsThisWeek: weekly.find((w) => w.courseId === id)?.seconds ?? 0,
    secondsAllTime: allTime.find((w) => w.courseId === id)?.seconds ?? 0,
  };
}

export function CourseWorkspaceScreen() {
  const { id, tab: initialTab } = useLocalSearchParams<{ id: string; tab?: Tab }>();
  const router = useRouter();
  const weekStartsOn = useSetting('weekStartsOn');
  const [tab, setTab] = useState<Tab>(initialTab ?? 'overview');
  const { data, loading, error } = useQuery(
    () => loadWorkspace(id, weekStartsOn),
    ['courses', 'meetings', 'topics', 'assignments', 'exams', 'semesters', 'sessions', 'notebooks', 'documents', 'flashcards', 'practice', 'conversations'],
    [id, weekStartsOn],
  );

  if (loading) return <Screen title="" back>{null}</Screen>;
  if (error || !data) {
    return (
      <Screen title="Course" back>
        <Card>
          <EmptyState
            icon={X}
            title={error ? 'This course could not be loaded' : 'This course no longer exists'}
            body={error?.message}
          />
        </Card>
      </Screen>
    );
  }

  const { course } = data;
  const open = data.assignments.filter((a) => a.status !== 'done');
  const meta = [course.code, course.professor, data.semesterName].filter(Boolean).join('  ·  ');

  return (
    <Screen
      back
      title={course.name}
      subtitle={meta || undefined}
      leading={<CourseTab color={course.color} height={44} />}
      actions={
        <>
          <IconButton
            icon={course.archivedAt ? ArchiveX : Archive}
            label={course.archivedAt ? 'Restore from archive' : 'Archive course'}
            onPress={() => setCourseArchived(course, !course.archivedAt)}
          />
          <Button
            label="Edit"
            icon={Pencil}
            onPress={() => router.push({ pathname: '/course-form', params: { id: course.id } })}
          />
        </>
      }
      toolbar={
        <TabStrip
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'overview', label: 'Overview' },
            { value: 'notes', label: 'Notes', count: data.counts.notebooks },
            { value: 'documents', label: 'Documents', count: data.counts.documents },
            { value: 'tasks', label: 'Tasks', count: open.length },
            { value: 'practice', label: 'Practice', count: data.counts.practiceExams + data.counts.decks },
            { value: 'tutor', label: 'AI Tutor', count: data.counts.conversations },
          ]}
        />
      }
    >
      {course.archivedAt ? (
        <Text variant="small" tone="warning" style={{ marginBottom: space[4] }}>
          Archived {format.shortDate(course.archivedAt)}. It is hidden from Overview and the calendar.
        </Text>
      ) : null}
      {tab === 'overview' ? <OverviewTab data={data} onShowTasks={() => setTab('tasks')} /> : null}
      {tab === 'tasks' ? <TasksTab data={data} /> : null}
      {tab === 'notes' ? <CourseNotebooks courseId={course.id} /> : null}
      {tab === 'documents' ? <CourseDocuments courseId={course.id} /> : null}
      {tab === 'practice' ? (
        <LaterPhase icon={ClipboardCheck} phase={4} title="Practice exams and flashcards" count={data.counts.practiceExams + data.counts.decks} noun="item" />
      ) : null}
      {tab === 'tutor' ? (
        <LaterPhase icon={Sparkles} phase={3} title="Course tutor conversations" count={data.counts.conversations} noun="conversation" />
      ) : null}
    </Screen>
  );
}

type WorkspaceData = NonNullable<Awaited<ReturnType<typeof loadWorkspace>>>;

function OverviewTab({ data, onShowTasks }: { data: WorkspaceData; onShowTasks: () => void }) {
  const { isTablet } = useLayout();
  const router = useRouter();
  const now = useNow(60_000);
  const upcomingExams = data.exams.filter((e) => e.startsAt >= now);
  const nextExam = upcomingExams[0];
  const open = data.assignments.filter((a) => a.status !== 'done');

  return (
    <View style={[styles.columns, !isTablet && styles.stack]}>
      <View style={[styles.mainCol, { gap: space[6] }]}>
        <Card>
          <SectionHeader
            title="Open work"
            detail={open.length ? String(open.length) : undefined}
            action={
              <Button
                label="Add"
                icon={Plus}
                size="sm"
                onPress={() => router.push({ pathname: '/assignment-form', params: { courseId: data.course.id } })}
              />
            }
          />
          {open.length ? (
            <>
              {open.slice(0, 6).map((a, i) => (
                <View key={a.id}>
                  {i > 0 ? <Divider inset={36} /> : null}
                  <AssignmentRow assignment={a} now={now} />
                </View>
              ))}
              {open.length > 6 ? (
                <Button label={`Show all ${open.length}`} variant="ghost" size="sm" onPress={onShowTasks} />
              ) : null}
            </>
          ) : (
            <EmptyState compact icon={ListTodo} title="Nothing open" body="Assignments you add for this course appear here, soonest first." />
          )}
        </Card>
        <Card>
          <SectionHeader title="Weekly schedule" detail={data.meetings.length ? `${data.meetings.length} per week` : undefined} />
          <Schedule meetings={data.meetings} onEdit={() => router.push({ pathname: '/course-form', params: { id: data.course.id } })} />
        </Card>
      </View>

      <View style={[styles.sideCol, { gap: space[6] }]}>
        <Card>
          <SectionHeader
            title="Next exam"
            action={
              <IconButton
                icon={Plus}
                label="Add exam"
                onPress={() => router.push({ pathname: '/exam-form', params: { courseId: data.course.id } })}
              />
            }
          />
          {nextExam ? (
            <View style={{ gap: space[2] }}>
              <Text variant="figure" tabular>
                {calendarDaysBetween(now, nextExam.startsAt) === 0
                  ? 'Today'
                  : `${calendarDaysBetween(now, nextExam.startsAt)} days`}
              </Text>
              <Text variant="bodyMedium">{nextExam.title}</Text>
              <Text variant="small" tone="secondary">
                {format.dateTime(nextExam.startsAt)}
                {nextExam.location ? `  ·  ${nextExam.location}` : ''}
              </Text>
            </View>
          ) : (
            <Text variant="small" tone="muted">
              No upcoming exam. Add one to see a countdown here and on Overview.
            </Text>
          )}
        </Card>
        <Card>
          <SectionHeader title="Study time" />
          <View style={styles.stats}>
            <Stat label="This week" value={formatDuration(data.secondsThisWeek)} />
            <Stat label="All time" value={formatDuration(data.secondsAllTime)} />
          </View>
          <Text variant="caption" tone="muted" style={{ marginTop: space[3] }}>
            From focus sessions and manual entries logged against this course
          </Text>
        </Card>
        <Card>
          <TopicsEditor courseId={data.course.id} topics={data.topics} />
        </Card>
      </View>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: space[1] }}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="title" tabular style={{ fontFamily: fontFamily.monoMedium }}>
        {value}
      </Text>
    </View>
  );
}

function Schedule({ meetings, onEdit }: { meetings: CourseMeeting[]; onEdit: () => void }) {
  const days = weekdayNames('long');
  if (!meetings.length) {
    return (
      <EmptyState
        compact
        icon={CalendarClock}
        title="No class times"
        body="Add lecture, lab and tutorial times so they show up on Overview and in the calendar."
        action={<Button label="Add class times" size="sm" onPress={onEdit} />}
      />
    );
  }
  return (
    <View>
      {meetings.map((m, i) => (
        <View key={m.id}>
          {i > 0 ? <Divider /> : null}
          <View style={styles.meetingRow}>
            <Text variant="body" style={{ width: 120 }}>
              {days[m.weekday]}
            </Text>
            <Text variant="body" tabular style={{ width: 150 }}>
              {formatMinutes(m.startMinute)} – {formatMinutes(m.endMinute)}
            </Text>
            <Text variant="small" tone="secondary" numberOfLines={1} style={{ flex: 1 }}>
              {[m.kind[0]!.toUpperCase() + m.kind.slice(1), m.location].filter(Boolean).join('  ·  ')}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

function TopicsEditor({ courseId, topics }: { courseId: string; topics: Topic[] }) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState('');
  const add = async () => {
    if (!draft.trim()) return;
    try {
      await mutate(['topics'], () => coursesRepo.addTopic(db(), courseId, draft));
      setDraft('');
    } catch (e) {
      showError(e);
    }
  };
  return (
    <View>
      <SectionHeader title="Topics" detail={topics.length ? String(topics.length) : undefined} />
      {topics.map((t) => (
        <View key={t.id} style={styles.topicRow}>
          <Text variant="body" style={{ flex: 1 }} numberOfLines={2}>
            {t.name}
          </Text>
          <IconButton
            icon={X}
            label={`Remove topic ${t.name}`}
            size={32}
            onPress={() => mutate(['topics'], () => coursesRepo.removeTopic(db(), t.id)).catch(showError)}
          />
        </View>
      ))}
      <View style={[styles.topicInput, { borderColor: colors.hairline, backgroundColor: colors.raised }]}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          placeholder="Add a topic"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="New topic name"
          returnKeyType="done"
          blurOnSubmit={false}
          style={[styles.topicField, { color: colors.text }]}
        />
        <IconButton icon={Plus} label="Add topic" size={36} onPress={add} disabled={!draft.trim()} />
      </View>
      <Meta>Used later to tag flashcards and track weak topics</Meta>
    </View>
  );
}

function TasksTab({ data }: { data: WorkspaceData }) {
  const router = useRouter();
  const { isTablet } = useLayout();
  const now = useNow(60_000);
  const open = data.assignments.filter((a) => a.status !== 'done');
  const done = data.assignments.filter((a) => a.status === 'done');
  return (
    <View style={[styles.columns, !isTablet && styles.stack]}>
      <Card style={styles.mainCol}>
        <SectionHeader
          title="Assignments"
          detail={`${open.length} open`}
          action={
            <Button
              label="Add"
              icon={Plus}
              size="sm"
              onPress={() => router.push({ pathname: '/assignment-form', params: { courseId: data.course.id } })}
            />
          }
        />
        {data.assignments.length === 0 ? (
          <EmptyState compact icon={ListTodo} title="No assignments yet" />
        ) : (
          <>
            {open.map((a, i) => (
              <View key={a.id}>
                {i > 0 ? <Divider inset={36} /> : null}
                <AssignmentRow assignment={a} now={now} />
              </View>
            ))}
            {done.length ? (
              <>
                <Text variant="label" tone="muted" style={{ marginTop: space[5], marginBottom: space[1] }}>
                  Completed
                </Text>
                {done.map((a) => (
                  <AssignmentRow key={a.id} assignment={a} now={now} />
                ))}
              </>
            ) : null}
          </>
        )}
      </Card>
      <Card style={styles.sideCol}>
        <SectionHeader
          title="Exams"
          action={
            <Button
              label="Add"
              icon={Plus}
              size="sm"
              onPress={() => router.push({ pathname: '/exam-form', params: { courseId: data.course.id } })}
            />
          }
        />
        {data.exams.length ? (
          data.exams.map((e) => <ExamRow key={e.id} exam={e} now={now} />)
        ) : (
          <EmptyState compact icon={CalendarClock} title="No exams scheduled" />
        )}
      </Card>
    </View>
  );
}

function CourseNotebooks({ courseId }: { courseId: string }) {
  const router = useRouter();
  const { data } = useQuery(() => notebooksRepo.list(db(), { courseId }), ['notebooks'], [courseId]);
  return (
    <View style={{ gap: space[4] }}>
      <View style={{ flexDirection: 'row' }}>
        <Button label="New notebook" icon={Plus} variant="primary" onPress={() => router.push({ pathname: '/notebook-form', params: { courseId } })} />
      </View>
      {data?.length ? (
        <NotebookGrid notebooks={data} />
      ) : data ? (
        <Card>
          <EmptyState icon={NotebookPen} title="No notebooks for this course" body="Notebooks you create here are filed under this course." />
        </Card>
      ) : null}
    </View>
  );
}

function CourseDocuments({ courseId }: { courseId: string }) {
  const { data } = useQuery(() => documentsRepo.list(db(), { courseId }), ['documents'], [courseId]);
  const { importing, run } = useImportPdfs(courseId);
  return (
    <View style={{ gap: space[4] }}>
      {pdfSupported ? (
        <View style={{ flexDirection: 'row' }}>
          <Button label="Import PDF" icon={FileUp} variant="primary" loading={importing} onPress={run} />
        </View>
      ) : null}
      {data?.length ? (
        <DocumentList documents={data} />
      ) : data ? (
        <Card>
          <EmptyState icon={FileText} title="No documents for this course" body="Lecture slides and readings you import here are filed under this course." />
        </Card>
      ) : null}
    </View>
  );
}

function LaterPhase({
  icon,
  phase,
  title,
  count,
  noun,
}: {
  icon: typeof NotebookPen;
  phase: number;
  title: string;
  count: number;
  noun: string;
}) {
  return (
    <Card>
      <EmptyState
        icon={icon}
        title={title}
        body={`Arrives in Phase ${phase}. ${count === 0 ? `No ${noun}s stored for this course yet.` : `${count} ${noun}${count === 1 ? '' : 's'} already linked to this course.`}`}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', gap: space[6], alignItems: 'flex-start' },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  mainCol: { flex: 3, minWidth: 0, alignSelf: 'stretch' },
  sideCol: { flex: 2, minWidth: 0, alignSelf: 'stretch' },
  stats: { flexDirection: 'row', gap: space[4] },
  meetingRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: space[3] },
  topicRow: { flexDirection: 'row', alignItems: 'center', minHeight: 40 },
  topicInput: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingLeft: space[3],
    marginTop: space[2],
    marginBottom: space[3],
  },
  topicField: { flex: 1, minHeight: 44, fontFamily: fontFamily.regular, fontSize: 15 },
});
