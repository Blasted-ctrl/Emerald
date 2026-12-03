import { usePreventRemove, useRouter } from 'expo-router';
import { BookOpenCheck, Play, Plus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, EmptyState, FieldLabel, Screen, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { knowledgeRepo, type Concept } from '@/database/repositories/knowledge';
import { LESSON_SUMMARY_MAX, LESSON_TITLE_MAX, lessonsRepo, validateLessonInput, type Lesson } from '@/database/repositories/lessons';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';
import type { Course } from '@/types/models';

import { BlockEditor } from './BlockEditor';
import { BLOCK_LABELS, BLOCK_TYPES, emptyBlock, insertBlock, LESSON_SCHEMA_VERSION, LIMITS, moveBlock, newBlockId, removeBlock, type BlockType, type LessonBlock } from './schema';

async function load(id: string | undefined) {
  const [courses, concepts, lesson] = await Promise.all([
    coursesRepo.list(db()),
    knowledgeRepo.listConcepts(db()),
    id ? lessonsRepo.get(db(), id) : Promise.resolve(null),
  ]);
  return { courses, concepts, lesson };
}

/** Creates or edits a lesson: details, then blocks that can be added, edited, reordered and deleted. */
export function LessonEditorScreen({ lessonId }: { lessonId?: string }) {
  const q = useQuery(() => load(lessonId), [], [lessonId]);
  if (q.loading) return <Screen title="Lesson" back>{null}</Screen>;
  if (!q.data || (lessonId && !q.data.lesson)) {
    return (
      <Screen title="Lesson" back>
        <EmptyState icon={BookOpenCheck} title="Lesson not found" body={q.error ? q.error.message : 'It may have been deleted.'} />
      </Screen>
    );
  }
  return <Editor key={q.data.lesson?.id ?? 'new'} courses={q.data.courses} concepts={q.data.concepts} lesson={q.data.lesson} />;
}

/** Blocks of a stored lesson, or raw blocks of one that failed validation so it can be repaired. */
function startingBlocks(lesson: Lesson | null): LessonBlock[] {
  if (lesson?.content) return lesson.content.blocks;
  if (lesson) return [];
  const a = newBlockId();
  return [emptyBlock('prediction', a), emptyBlock('explanation', newBlockId([a]))];
}

function Editor({ courses, concepts, lesson }: { courses: Course[]; concepts: Concept[]; lesson: Lesson | null }) {
  const router = useRouter();
  const [title, setTitle] = useState(lesson?.title ?? '');
  const [summary, setSummary] = useState(lesson?.summary ?? '');
  const [courseId, setCourseId] = useState<string | null>(lesson?.courseId ?? null);
  const [conceptId, setConceptId] = useState<string | null>(lesson?.conceptId ?? null);
  const [blocks, setBlocks] = useState<LessonBlock[]>(() => startingBlocks(lesson));
  const [dirty, setDirty] = useState(!lesson);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);

  usePreventRemove(dirty && !leaving, ({ repeat }) => {
    confirm({
      title: 'Discard changes?',
      message: 'Your edits to this lesson have not been saved.',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
      destructive: true,
    }).then((ok) => {
      if (ok) repeat();
    });
  });

  const touch = () => setDirty(true);
  const setBlocksDirty = (next: LessonBlock[]) => {
    setBlocks(next);
    touch();
  };

  const input = { title, summary, courseId, conceptId, content: { version: LESSON_SCHEMA_VERSION, blocks } };
  const checked = validateLessonInput(input);

  const save = async (thenPlay: boolean) => {
    if (!checked.ok) return;
    setSaving(true);
    try {
      const id = await mutate(['lessons', 'embeds'], async () => {
        if (lesson) {
          await lessonsRepo.update(db(), lesson.id, input);
          return lesson.id;
        }
        return lessonsRepo.create(db(), input);
      });
      setLeaving(true);
      setDirty(false);
      showToast({ message: 'Lesson saved' });
      requestAnimationFrame(() => {
        if (thenPlay) router.replace({ pathname: '/lessons/[id]', params: { id } });
        else router.back();
      });
    } catch (e) {
      showError(e, 'The lesson could not be saved');
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!lesson) return;
    const ok = await confirm({
      title: 'Delete this lesson?',
      message: 'The lesson, your progress in it and any cards placed on notebook pages are deleted. Learning evidence it recorded stays.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    try {
      await mutate(['lessons', 'embeds'], () => lessonsRepo.remove(db(), lesson.id));
      setLeaving(true);
      requestAnimationFrame(() => router.replace('/lessons'));
    } catch (e) {
      showError(e);
    }
  };

  const add = (type: BlockType) => {
    const id = newBlockId(blocks.map((b) => b.id));
    setBlocksDirty(insertBlock(blocks, blocks.length, emptyBlock(type, id)));
  };

  const conceptChoices = concepts.filter((c) => !courseId || c.courseId === courseId || c.id === conceptId).slice(0, 30);

  return (
    <Screen
      back
      title={lesson ? 'Edit lesson' : 'New lesson'}
      subtitle={lesson?.origin === 'ai' ? 'Drafted by AI from your request. Check every block before you rely on it.' : undefined}
      actions={
        <>
          {lesson ? <Button label="Delete" icon={Trash2} variant="ghost" onPress={remove} /> : null}
          <Button label="Save and play" icon={Play} variant="secondary" disabled={!checked.ok || saving} onPress={() => save(true)} />
          <Button label="Save" variant="primary" loading={saving} disabled={!checked.ok} onPress={() => save(false)} />
        </>
      }
    >
      <View style={styles.page}>
        {lesson && !lesson.content ? (
          <Card>
            <Text variant="label" tone="warning">
              The stored lesson failed validation and its blocks could not be loaded: {lesson.errors.slice(0, 3).join('; ')}. Add blocks again and save to repair it.
            </Text>
          </Card>
        ) : null}
        <Card style={{ gap: space[3] }}>
          <TextField label="Title" required value={title} onChangeText={(t) => { setTitle(t); touch(); }} maxLength={LESSON_TITLE_MAX} placeholder="e.g. Resonance in RLC circuits" />
          <TextField label="Summary" value={summary} onChangeText={(t) => { setSummary(t); touch(); }} maxLength={LESSON_SUMMARY_MAX} multiline placeholder="What the student can do afterwards" />
          {courses.length ? <CoursePicker courses={courses} value={courseId} allowNone onChange={(v) => { setCourseId(v); touch(); }} /> : null}
          {conceptChoices.length ? (
            <View style={{ gap: space[2] }}>
              <FieldLabel label="Concept" hint="Answers to checks, predictions and recall prompts count as evidence for it" />
              <FilterChips
                accessibilityLabel="Concept"
                value={conceptId ?? 'none'}
                onChange={(v) => {
                  setConceptId(v === 'none' ? null : v);
                  touch();
                }}
                options={[{ value: 'none', label: 'None' }, ...conceptChoices.map((c) => ({ value: c.id, label: c.name }))]}
              />
            </View>
          ) : null}
        </Card>

        {blocks.map((b, i) => (
          <BlockEditor
            key={b.id}
            block={b}
            index={i}
            count={blocks.length}
            onChange={(next) => setBlocksDirty(blocks.map((x) => (x.id === b.id ? next : x)))}
            onMove={(d) => setBlocksDirty(moveBlock(blocks, i, i + d))}
            onRemove={() => setBlocksDirty(removeBlock(blocks, b.id))}
          />
        ))}

        <Card style={{ gap: space[3] }}>
          <Text variant="label">Add a block</Text>
          <View style={styles.addRow}>
            {BLOCK_TYPES.map((t) => (
              <Button key={t} label={BLOCK_LABELS[t]} icon={Plus} variant="secondary" size="sm" disabled={blocks.length >= LIMITS.blocks} onPress={() => add(t)} />
            ))}
          </View>
          <Text variant="caption" tone="muted">
            A good order: a prediction or a real problem first, then the explanation, a worked example, check questions, a recall prompt and a reflection to finish.
          </Text>
        </Card>

        {!checked.ok ? (
          <Text variant="small" tone="warning" accessibilityLiveRegion="polite">
            Before saving: {checked.error}
          </Text>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { gap: space[4], maxWidth: 820, width: '100%' },
  addRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
