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
import { space } from '@/theme/tokens';
import type { Course } from '@/types/models';

import { PAPER_TEMPLATES, type PaperTemplate } from '../ink/types';
import { trashItems } from './library/actions';
import { PagePreview } from './PaperPreview';

export function NotebookFormScreen() {
  const { id, courseId, folderId } = useLocalSearchParams<{ id?: string; courseId?: string; folderId?: string }>();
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
  return <NotebookForm key={id ?? 'new'} courses={courses.data ?? []} initial={existing.data ?? null} presetCourseId={courseId ?? null} folderId={folderId ?? null} />;
}

function NotebookForm({
  courses,
  initial,
  presetCourseId,
  folderId,
}: {
  courses: Course[];
  initial: NotebookSummary | null;
  presetCourseId: string | null;
  /** Folder a new notebook is filed in (when created from inside a folder). */
  folderId: string | null;
}) {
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
    const id = await mutate(['notebooks'], () => notebooksRepo.create(db(), { ...input, folderId }));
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
      deleteLabel="Move to trash"
      // Reversible: the toast offers Undo, and the trash in Notes can restore it later.
      onDelete={initial ? () => trashItems([{ kind: 'notebook', id: initial.id }]) : undefined}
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
