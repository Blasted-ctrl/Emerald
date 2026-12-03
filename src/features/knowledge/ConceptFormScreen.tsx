import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { FieldLabel, FormSheet, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { knowledgeRepo, validateConcept, type Concept } from '@/database/repositories/knowledge';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showToast } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';
import type { Course } from '@/types/models';

export function ConceptFormScreen() {
  const { id, courseId } = useLocalSearchParams<{ id?: string; courseId?: string }>();
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const existing = useQuery(async () => (id ? knowledgeRepo.getConcept(db(), id) : null), [], [id]);
  if (courses.loading || existing.loading) return null;
  if (id && !existing.data) {
    return (
      <FormSheet title="Concept not found" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">This concept no longer exists.</Text>
      </FormSheet>
    );
  }
  return <ConceptForm key={id ?? 'new'} courses={courses.data ?? []} initial={existing.data ?? null} presetCourseId={courseId ?? null} />;
}

function ConceptForm({ courses, initial, presetCourseId }: { courses: Course[]; initial: Concept | null; presetCourseId: string | null }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [domain, setDomain] = useState(initial?.domain ?? '');
  const [courseId, setCourseId] = useState<string | null>(initial?.courseId ?? presetCourseId);
  const [topicId, setTopicId] = useState<string | null>(initial?.topicId ?? null);
  const [dirty, setDirty] = useState(false);
  const topics = useQuery(async () => (courseId ? coursesRepo.listTopics(db(), courseId) : []), ['topics'], [courseId]);

  const input = { name, description, domain, courseId, topicId };
  const problem = validateConcept(input);
  const touch = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
  };

  const save = async () => {
    if (problem) throw new Error(problem);
    await mutate(['knowledge'], async () => {
      if (initial) await knowledgeRepo.updateConcept(db(), initial.id, input);
      else {
        await knowledgeRepo.createConcept(db(), input);
        showToast({ message: `${name.trim()} added` });
      }
    });
  };

  return (
    <FormSheet
      title={initial ? 'Edit concept' : 'New concept'}
      saveLabel={initial ? 'Save' : 'Add concept'}
      onSave={save}
      canSave={!problem}
      dirty={dirty}
      afterDeleteHref="/knowledge"
      onDelete={
        initial
          ? async () => {
              const impact = await knowledgeRepo.conceptImpact(db(), initial.id);
              const ok = await confirm({
                title: `Delete ${initial.name}?`,
                message: 'This cannot be undone.',
                details: [
                  `Deleted with it: ${impact.evidence} evidence records and ${impact.edges} connections`,
                  impact.mistakes ? `Kept: ${impact.mistakes} mistake journal entries (unlinked from this concept)` : '',
                  'Flashcards, exam answers and course topics are not changed.',
                ].filter(Boolean),
                confirmLabel: 'Delete concept',
                destructive: true,
              });
              if (!ok) return false;
              await mutate(['knowledge'], () => knowledgeRepo.removeConcept(db(), initial.id));
              return true;
            }
          : undefined
      }
    >
      <TextField label="Name" required value={name} onChangeText={touch(setName)} placeholder="Chain rule" autoFocus={!initial} maxLength={160} />
      <TextField
        label="Description"
        value={description}
        onChangeText={touch(setDescription)}
        multiline
        placeholder="What the concept says, in your words"
      />
      <TextField label="Domain" value={domain} onChangeText={touch(setDomain)} placeholder="Calculus, mechanics, statistics…" maxLength={80} />
      {courses.length ? (
        <CoursePicker
          courses={courses}
          value={courseId}
          allowNone
          onChange={(v) => {
            touch(setCourseId)(v);
            setTopicId(null);
          }}
        />
      ) : null}
      {courseId && topics.data?.length ? (
        <View style={{ gap: space[2] }}>
          <FieldLabel label="Course topic" hint="Reviews and answers on this topic count as evidence" />
          <FilterChips
            accessibilityLabel="Course topic"
            value={topicId ?? 'none'}
            onChange={(v) => touch(setTopicId)(v === 'none' ? null : v)}
            options={[{ value: 'none', label: 'None' }, ...topics.data.map((t) => ({ value: t.id, label: t.name }))]}
          />
        </View>
      ) : null}
      <Text variant="caption" tone="muted">
        Flashcards and practice questions whose topic matches this concept’s name (or its course topic) are counted as evidence automatically.
      </Text>
    </FormSheet>
  );
}
