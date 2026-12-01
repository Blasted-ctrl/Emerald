import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FieldLabel, FormSheet, PressableScale, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { notebooksRepo, validateNotebook, type NotebookSummary } from '@/database/repositories/notebooks';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { useInkSettings } from '@/stores/inkSettingsStore';
import { confirm } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';
import type { Course } from '@/types/models';

import { PAPER_TEMPLATES, type PaperTemplate } from '../ink/types';
import { PagePreview } from './PaperPreview';

export function NotebookFormScreen() {
  const { id, courseId } = useLocalSearchParams<{ id?: string; courseId?: string }>();
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const existing = useQuery(async () => (id ? notebooksRepo.get(db(), id) : null), [], [id]);
  if (courses.loading || existing.loading) return null;
  if (id && !existing.data) {
    return (
      <FormSheet title="Notebook not found" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">This notebook no longer exists.</Text>
      </FormSheet>
    );
  }
  return <NotebookForm key={id ?? 'new'} courses={courses.data ?? []} initial={existing.data ?? null} presetCourseId={courseId ?? null} />;
}

function NotebookForm({ courses, initial, presetCourseId }: { courses: Course[]; initial: NotebookSummary | null; presetCourseId: string | null }) {
  const defaultPaper = useInkSettings((s) => s.defaultPaper);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [courseId, setCourseId] = useState<string | null>(initial?.courseId ?? presetCourseId);
  const [paper, setPaper] = useState<PaperTemplate>(initial?.paperTemplate ?? defaultPaper);
  const [dirty, setDirty] = useState(false);
  const touch = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
  };

  const save = async () => {
    const input = { title, courseId, paperTemplate: paper };
    const problem = validateNotebook(input);
    if (problem) throw new Error(problem);
    if (initial) {
      await mutate(['notebooks'], () => notebooksRepo.update(db(), initial.id, input));
      return;
    }
    const id = await mutate(['notebooks'], () => notebooksRepo.create(db(), input));
    // Replace the form with the new notebook so Back returns to the list.
    return `/notebook/${id}`;
  };

  return (
    <FormSheet
      title={initial ? 'Notebook details' : 'New notebook'}
      saveLabel={initial ? 'Save' : 'Create'}
      onSave={save}
      canSave={title.trim().length > 0}
      dirty={dirty}
      onDelete={
        initial
          ? async () => {
              const strokes = await notebooksRepo.strokeCount(db(), initial.id);
              const ok = await confirm({
                title: `Delete ${initial.title}?`,
                message: 'The notebook and everything written in it will be permanently deleted.',
                details: [`${initial.pageCount} page${initial.pageCount === 1 ? '' : 's'}, ${strokes} stroke${strokes === 1 ? '' : 's'}`],
                confirmLabel: 'Delete notebook',
                destructive: true,
              });
              if (!ok) return false;
              await mutate(['notebooks'], () => notebooksRepo.remove(db(), initial.id));
              return true;
            }
          : undefined
      }
      afterDeleteHref="/notebooks"
    >
      <TextField label="Title" required value={title} onChangeText={touch(setTitle)} placeholder="Lecture 12: Laplace transforms" autoFocus={!initial} />
      <CoursePicker courses={courses} value={courseId} onChange={(v) => touch(setCourseId)(v)} allowNone />
      <View style={{ gap: space[2] }}>
        <FieldLabel label={initial ? 'Paper for new pages' : 'Paper'} />
        <View style={styles.papers} accessibilityRole="radiogroup" accessibilityLabel="Paper">
          {PAPER_TEMPLATES.map((p) => (
            <PressableScale
              key={p.id}
              accessibilityRole="radio"
              accessibilityLabel={p.label}
              accessibilityState={{ selected: paper === p.id }}
              onPress={() => touch(setPaper)(p.id)}
              style={styles.paper}
            >
              <PagePreview template={p.id} width={64} selected={paper === p.id} />
              <Text variant="caption" tone={paper === p.id ? 'accent' : 'secondary'}>
                {p.label}
              </Text>
            </PressableScale>
          ))}
        </View>
      </View>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  papers: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  paper: { alignItems: 'center', gap: space[1] },
});
