import { useRouter } from 'expo-router';
import { BookOpenCheck, Pencil, Plus, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, CourseTab, EmptyState, IconButton, PressableScale, Screen, Text } from '@/components/ui';
import { db } from '@/database/client';
import { lessonsRepo, type LessonSummary } from '@/database/repositories/lessons';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconStroke, space } from '@/theme/tokens';
import { format } from '@/utils/date';

import { STARTER_LESSON } from './starter';

/** Every lesson, most recently used first, with where the student is in each. */
export function LessonsScreen() {
  const router = useRouter();
  const { data, error } = useQuery(() => lessonsRepo.list(db()), ['lessons', 'knowledge', 'courses']);
  const [adding, setAdding] = useState(false);

  const addExample = async () => {
    setAdding(true);
    try {
      const id = await mutate(['lessons'], () => lessonsRepo.create(db(), { ...STARTER_LESSON, courseId: null, conceptId: null }));
      router.push({ pathname: '/lessons/[id]', params: { id } });
    } catch (e) {
      showError(e);
    } finally {
      setAdding(false);
    }
  };

  const lessons = data ?? [];
  const started = lessons.filter((l) => l.progress && !l.progress.completedAt);
  const rest = lessons.filter((l) => !(l.progress && !l.progress.completedAt));

  return (
    <Screen
      back
      title="Lessons"
      subtitle="Short interactive lessons: predict, read, work through an example, check yourself, explore in the Lab and reflect. Progress is saved after every step."
      actions={
        <>
          <Button label="Draft with AI" icon={Sparkles} variant="secondary" onPress={() => router.push('/lessons/generate')} />
          <Button label="New lesson" icon={Plus} variant="primary" onPress={() => router.push('/lessons/edit')} />
        </>
      }
    >
      <View style={styles.page}>
        {error ? (
          <Text tone="danger">{error.message}</Text>
        ) : !data ? null : lessons.length ? (
          <>
            {started.length ? <Group title="Continue">{started.map((l) => <LessonRow key={l.id} lesson={l} />)}</Group> : null}
            {rest.length ? <Group title={started.length ? 'All lessons' : 'Lessons'}>{rest.map((l) => <LessonRow key={l.id} lesson={l} />)}</Group> : null}
          </>
        ) : (
          <EmptyState
            icon={BookOpenCheck}
            title="No lessons yet"
            body="Write your own, draft one with your AI server, or try the example lesson on RLC resonance. Lessons work fully offline."
            action={<Button label="Try the example lesson" loading={adding} onPress={addExample} />}
          />
        )}
      </View>
    </Screen>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="label" tone="secondary">
        {title}
      </Text>
      <View style={{ gap: space[1] }}>{children}</View>
    </View>
  );
}

function LessonRow({ lesson }: { lesson: LessonSummary }) {
  const router = useRouter();
  const { colors } = useTheme();
  const p = lesson.progress;
  const status = !p ? 'Not started' : p.completedAt ? `Completed ${format.shortDate(p.completedAt)}` : `${p.done} of ${p.total} done`;
  const meta = [
    `${lesson.blockCount} block${lesson.blockCount === 1 ? '' : 's'}`,
    lesson.conceptName,
    lesson.courseName,
    lesson.origin === 'ai' ? 'AI draft' : null,
    status,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={[styles.row, { borderColor: colors.hairline }]}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`${lesson.title}, ${meta}`}
        onPress={() => router.push({ pathname: '/lessons/[id]', params: { id: lesson.id } })}
        style={styles.main}
      >
        {lesson.courseColor ? <CourseTab color={lesson.courseColor} height={36} /> : null}
        <BookOpenCheck size={18} color={colors.textSecondary} strokeWidth={iconStroke} style={{ marginTop: 2 }} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="label" numberOfLines={2}>
            {lesson.title}
          </Text>
          {lesson.summary ? (
            <Text variant="small" tone="secondary" numberOfLines={2}>
              {lesson.summary}
            </Text>
          ) : null}
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {meta}
          </Text>
          {p && !p.completedAt && p.total ? (
            <View style={[styles.track, { backgroundColor: colors.raised }]}>
              <View style={[styles.fill, { width: `${Math.round((p.done / p.total) * 100)}%`, backgroundColor: colors.primary }]} />
            </View>
          ) : null}
        </View>
      </PressableScale>
      <IconButton icon={Pencil} label={`Edit ${lesson.title}`} size={36} onPress={() => router.push({ pathname: '/lessons/edit', params: { id: lesson.id } })} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: space[5], maxWidth: 900, width: '100%' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2], paddingVertical: space[3], borderBottomWidth: StyleSheet.hairlineWidth },
  track: { height: 4, borderRadius: 2, overflow: 'hidden', maxWidth: 320 },
  fill: { height: 4, borderRadius: 2 },
  main: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
});
