import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { FieldLabel, FormSheet, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import {
  MAX_STATEMENT,
  OBSERVATION_KIND_LABELS,
  OBSERVATION_KINDS,
  observationsRepo,
  validateObservation,
  type Observation,
  type ObservationKind,
} from '@/database/repositories/observations';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';
import type { Course } from '@/types/models';

async function load(id: string | undefined) {
  const [courses, observation] = await Promise.all([
    coursesRepo.list(db()),
    id ? observationsRepo.get(db(), id) : Promise.resolve(null),
  ]);
  return { courses, observation };
}

export function ObservationFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const data = useQuery(() => load(id), [], [id]);
  if (data.loading) return null;
  if (!data.data || (id && !data.data.observation)) {
    return (
      <FormSheet title="Observation" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">
          {data.error ? data.error.message : 'This note no longer exists.'}
        </Text>
      </FormSheet>
    );
  }
  return (
    <ObservationForm
      key={data.data.observation?.id ?? 'new'}
      courses={data.data.courses}
      initial={data.data.observation}
    />
  );
}

function ObservationForm({ courses, initial }: { courses: Course[]; initial: Observation | null }) {
  const [kind, setKind] = useState<ObservationKind>(initial?.kind ?? 'difficulty');
  const [statement, setStatement] = useState(initial?.statement ?? '');
  const [evidence, setEvidence] = useState(initial?.evidence ?? '');
  const [share, setShare] = useState(initial?.shareWithTutor ?? true);
  const [courseId, setCourseId] = useState<string | null>(initial?.courseId ?? null);
  const [dirty, setDirty] = useState(false);
  const touch =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setDirty(true);
    };

  const input = {
    kind,
    statement,
    evidence,
    shareWithTutor: share,
    courseId,
    conceptId: initial?.conceptId ?? null,
  };
  const problem = validateObservation(input);

  return (
    <FormSheet
      title={initial ? 'Note about your learning' : 'Add a note'}
      saveLabel={initial ? 'Save' : 'Add'}
      onSave={() =>
        mutate(
          ['observations'],
          async () =>
            void (initial
              ? await observationsRepo.update(db(), initial.id, input)
              : await observationsRepo.create(db(), input)),
        )
      }
      canSave={!problem}
      dirty={dirty}
      onDelete={
        initial
          ? async () => {
              const ok = await confirm({
                title: 'Delete this note?',
                message:
                  initial.origin === 'records'
                    ? 'It is removed and will not be suggested again.'
                    : 'It is removed from this device.',
                confirmLabel: 'Delete',
                destructive: true,
              });
              if (!ok) return false;
              await mutate(['observations'], () => observationsRepo.remove(db(), initial.id));
              return true;
            }
          : undefined
      }
    >
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Kind" />
        <FilterChips
          accessibilityLabel="Kind"
          value={kind}
          onChange={touch(setKind)}
          options={OBSERVATION_KINDS.map((k) => ({ value: k, label: OBSERVATION_KIND_LABELS[k] }))}
        />
      </View>
      <TextField
        label="Note"
        required
        value={statement}
        onChangeText={touch(setStatement)}
        multiline
        placeholder="e.g. Loses track of signs when expanding brackets; prefers a picture before the algebra"
        error={
          statement.trim().length > MAX_STATEMENT
            ? `Keep it under ${MAX_STATEMENT} characters`
            : undefined
        }
      />
      <TextField
        label="Why you think so"
        value={evidence}
        onChangeText={touch(setEvidence)}
        multiline
        placeholder="Optional. Only shown here, not sent to the tutor"
      />
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Tutor" />
        <SegmentedControl
          accessibilityLabel="Share with the tutor"
          value={share ? 'share' : 'private'}
          onChange={(v) => touch(setShare)(v === 'share')}
          options={[
            { value: 'share', label: 'Share with the tutor' },
            { value: 'private', label: 'Keep private' },
          ]}
        />
      </View>
      <CoursePicker courses={courses} value={courseId} onChange={touch(setCourseId)} allowNone />
    </FormSheet>
  );
}
