import { useRouter } from 'expo-router';
import { Settings, Sparkles } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button, Card, EmptyState, FieldLabel, Screen, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { lessonsRepo } from '@/database/repositories/lessons';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { useQuery } from '@/hooks/useQuery';
import { isAbort } from '@/services/ai/client';
import { useAiConfigured } from '@/services/ai/connection';
import { mutate } from '@/stores/dataStore';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

import { generateLesson } from './generate';
import { LESSON_LEVELS, LEVEL_LABELS, type LessonLevel } from './generatePrompt';

const LENGTHS = [
  { value: 6, label: 'Short' },
  { value: 10, label: 'Standard' },
  { value: 14, label: 'Long' },
] as const;

/**
 * Drafts a lesson on the user's AI server. The result is validated strictly,
 * saved as an AI draft and opened in the editor to be checked.
 */
export function GenerateLessonScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const configured = useAiConfigured();
  const refs = useQuery(async () => {
    const [courses, concepts] = await Promise.all([coursesRepo.list(db()), knowledgeRepo.listConcepts(db())]);
    return { courses, concepts };
  }, ['courses', 'knowledge']);
  const [topic, setTopic] = useState('');
  const [focus, setFocus] = useState('');
  const [level, setLevel] = useState<LessonLevel>('standard');
  const [blocks, setBlocks] = useState<number>(10);
  const [courseId, setCourseId] = useState<string | null>(null);
  const [conceptId, setConceptId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  const courses = refs.data?.courses ?? [];
  const concepts = (refs.data?.concepts ?? []).filter((c) => !courseId || c.courseId === courseId || c.id === conceptId).slice(0, 30);
  const concept = refs.data?.concepts.find((c) => c.id === conceptId) ?? null;
  const course = courses.find((c) => c.id === courseId) ?? null;
  const canGenerate = configured && !running && topic.trim().length > 0;

  const generate = async () => {
    if (!canGenerate) return;
    const abort = new AbortController();
    controller.current = abort;
    setRunning(true);
    try {
      const lesson = await generateLesson({ topic, focus, level, blocks, conceptName: concept?.name ?? null, courseName: course?.name ?? null, signal: abort.signal });
      if (abort.signal.aborted) return;
      const id = await mutate(['lessons'], () =>
        lessonsRepo.create(db(), { title: lesson.title, summary: lesson.summary, courseId, conceptId, content: lesson.content }, Date.now(), 'ai'),
      );
      router.replace({ pathname: '/lessons/edit', params: { id } });
    } catch (e) {
      if (!isAbort(e) && !abort.signal.aborted) showError(e, 'The lesson could not be drafted');
    } finally {
      if (controller.current === abort) controller.current = null;
      setRunning(false);
    }
  };

  return (
    <Screen back title="Draft a lesson with AI" subtitle="Your AI server writes a first draft. It is checked against the lesson schema, saved, and opened for you to review and edit.">
      <View style={styles.column}>
        {!configured ? (
          <Card>
            <EmptyState
              icon={Settings}
              title="Connect the AI server in Settings"
              body="Drafting runs on your own Emerald AI server. Without it you can still write lessons yourself; everything else about lessons works offline."
              action={<Button label="Open Settings" icon={Settings} variant="primary" onPress={() => router.push('/settings')} />}
              compact
            />
          </Card>
        ) : null}
        <Card style={{ gap: space[5] }}>
          <TextField label="What should it teach?" required value={topic} onChangeText={setTopic} placeholder="e.g. Choosing a method for integrals of rational functions" maxLength={300} />
          <TextField label="Focus or what you already know" value={focus} onChangeText={setFocus} multiline placeholder="Optional, e.g. I know partial fractions but not when to use them" maxLength={1000} />
          <View style={{ gap: space[2] }}>
            <FieldLabel label="Level" />
            <SegmentedControl accessibilityLabel="Level" value={level} onChange={setLevel} options={LESSON_LEVELS.map((l) => ({ value: l, label: LEVEL_LABELS[l] }))} />
          </View>
          <View style={{ gap: space[2] }}>
            <FieldLabel label="Length" />
            <SegmentedControl accessibilityLabel="Length" value={blocks} onChange={setBlocks} options={LENGTHS.map((l) => ({ value: l.value, label: `${l.label} · ${l.value} blocks` }))} />
          </View>
          {courses.length ? <CoursePicker courses={courses} value={courseId} allowNone onChange={setCourseId} /> : null}
          {concepts.length ? (
            <View style={{ gap: space[2] }}>
              <FieldLabel label="Concept" hint="Answers in the lesson count as evidence for it" />
              <FilterChips
                accessibilityLabel="Concept"
                value={conceptId ?? 'none'}
                onChange={(v) => setConceptId(v === 'none' ? null : v)}
                options={[{ value: 'none', label: 'None' }, ...concepts.map((c) => ({ value: c.id, label: c.name }))]}
              />
            </View>
          ) : null}
          <View style={styles.footer}>
            {running ? (
              <View style={styles.progress} accessibilityLiveRegion="polite">
                <ActivityIndicator size="small" color={colors.primary} />
                <Text variant="small" tone="secondary">
                  Writing and checking the lesson
                </Text>
              </View>
            ) : (
              <View style={{ flex: 1 }} />
            )}
            {running ? <Button label="Stop" variant="ghost" onPress={() => controller.current?.abort()} /> : null}
            <Button label="Draft lesson" icon={Sparkles} variant="primary" disabled={!canGenerate} onPress={generate} />
          </View>
        </Card>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  column: { gap: space[4], maxWidth: 720, width: '100%' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  progress: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
