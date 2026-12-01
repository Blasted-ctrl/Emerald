import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { FormSheet, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { flashcardsRepo, type Deck } from '@/database/repositories/flashcards';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm } from '@/stores/overlayStore';
import type { Course } from '@/types/models';

import { plural } from './format';
import { deleteCardImages } from './images';

export function DeckFormScreen() {
  const { id, courseId } = useLocalSearchParams<{ id?: string; courseId?: string }>();
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const existing = useQuery(async () => (id ? flashcardsRepo.getDeck(db(), id) : null), [], [id]);
  if (courses.loading || existing.loading) return null;
  if (id && !existing.data) {
    return (
      <FormSheet title="Deck not found" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">This deck no longer exists.</Text>
      </FormSheet>
    );
  }
  return <DeckForm key={id ?? 'new'} courses={courses.data ?? []} initial={existing.data ?? null} presetCourseId={courseId ?? null} />;
}

function DeckForm({ courses, initial, presetCourseId }: { courses: Course[]; initial: Deck | null; presetCourseId: string | null }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [courseId, setCourseId] = useState<string | null>(initial?.courseId ?? presetCourseId);
  const [dirty, setDirty] = useState(false);
  const touch =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setDirty(true);
    };

  const save = async () => {
    const input = { name, description, courseId };
    if (initial) {
      await mutate(['flashcards'], () => flashcardsRepo.updateDeck(db(), initial.id, input));
      return;
    }
    const id = await mutate(['flashcards'], () => flashcardsRepo.createDeck(db(), input));
    return `/flashcards/${id}`;
  };

  const remove = async () => {
    if (!initial) return false;
    const ok = await confirm({
      title: `Delete ${initial.name}?`,
      message: 'The deck, its cards and their review history will be permanently deleted.',
      details: [plural(initial.total, 'card')],
      confirmLabel: 'Delete deck',
      destructive: true,
    });
    if (!ok) return false;
    const images = await mutate(['flashcards'], () => flashcardsRepo.removeDeck(db(), initial.id));
    deleteCardImages(images);
    return true;
  };

  return (
    <FormSheet
      title={initial ? 'Deck details' : 'New deck'}
      saveLabel={initial ? 'Save' : 'Create'}
      onSave={save}
      canSave={name.trim().length > 0}
      dirty={dirty}
      onDelete={initial ? remove : undefined}
      afterDeleteHref="/flashcards"
    >
      <TextField label="Name" required value={name} onChangeText={touch(setName)} placeholder="Laplace transforms" autoFocus={!initial} maxLength={160} />
      <TextField
        label="Description"
        value={description}
        onChangeText={touch(setDescription)}
        placeholder="What this deck covers"
        multiline
        style={{ minHeight: 72 }}
      />
      <CoursePicker courses={courses} value={courseId} onChange={(v) => touch(setCourseId)(v)} allowNone />
    </FormSheet>
  );
}
