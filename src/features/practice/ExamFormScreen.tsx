import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { FieldLabel, FormSheet, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { practiceRepo, validateExam, type PracticeExamSummary } from '@/database/repositories/practice';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';
import type { Course } from '@/types/models';

import { Stepper } from './components';
import type { Difficulty } from './model';

type DifficultyChoice = Difficulty | 'none';

export function ExamFormScreen() {
  const { id, courseId } = useLocalSearchParams<{ id?: string; courseId?: string }>();
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const existing = useQuery(async () => (id ? practiceRepo.get(db(), id) : null), [], [id]);
  if (courses.loading || existing.loading) return null;
  if (id && !existing.data) {
    return (
      <FormSheet title="Exam not found" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">This practice exam no longer exists.</Text>
      </FormSheet>
    );
  }
  return <ExamForm key={id ?? 'new'} courses={courses.data ?? []} initial={existing.data ?? null} presetCourseId={courseId ?? null} />;
}

function ExamForm({ courses, initial, presetCourseId }: { courses: Course[]; initial: PracticeExamSummary | null; presetCourseId: string | null }) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [courseId, setCourseId] = useState<string | null>(initial?.courseId ?? presetCourseId);
  const [timed, setTimed] = useState(initial?.timeLimitMinutes != null);
  const [minutes, setMinutes] = useState(initial?.timeLimitMinutes ?? 30);
  const [difficulty, setDifficulty] = useState<DifficultyChoice>(initial?.difficulty ?? 'none');
  const [dirty, setDirty] = useState(false);
  const touch =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setDirty(true);
    };

  const input = {
    title,
    description,
    courseId,
    timeLimitMinutes: timed ? minutes : null,
    difficulty: difficulty === 'none' ? null : difficulty,
  };

  const save = async () => {
    const problem = validateExam(input);
    if (problem) throw new Error(problem);
    if (initial) {
      await mutate(['practice'], () => practiceRepo.update(db(), initial.id, input));
      return;
    }
    const id = await mutate(['practice'], () => practiceRepo.create(db(), input));
    return `/exams/${id}`;
  };

  return (
    <FormSheet
      title={initial ? 'Exam details' : 'New practice exam'}
      saveLabel={initial ? 'Save' : 'Create'}
      onSave={save}
      canSave={title.trim().length > 0}
      dirty={dirty}
      onDelete={
        initial
          ? async () => {
              const ok = await confirm({
                title: `Delete ${initial.title}?`,
                message: 'The exam, its questions and every attempt at it will be permanently deleted.',
                details: [
                  `${initial.questionCount} question${initial.questionCount === 1 ? '' : 's'}`,
                  `${initial.attemptCount} submitted attempt${initial.attemptCount === 1 ? '' : 's'}`,
                ],
                confirmLabel: 'Delete exam',
                destructive: true,
              });
              if (!ok) return false;
              await mutate(['practice'], () => practiceRepo.remove(db(), initial.id));
              return true;
            }
          : undefined
      }
      afterDeleteHref="/exams"
    >
      <TextField label="Title" required value={title} onChangeText={touch(setTitle)} placeholder="Signals and systems: midterm 1" autoFocus={!initial} />
      <TextField
        label="Description"
        value={description}
        onChangeText={touch(setDescription)}
        placeholder="What this exam covers"
        multiline
      />
      <CoursePicker courses={courses} value={courseId} onChange={(v) => touch(setCourseId)(v)} allowNone />
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Time limit" hint="Default when you start an attempt" />
        <SegmentedControl
          accessibilityLabel="Time limit"
          value={timed ? 'timed' : 'untimed'}
          onChange={(v) => touch(setTimed)(v === 'timed')}
          options={[
            { value: 'untimed', label: 'Untimed' },
            { value: 'timed', label: 'Timed' },
          ]}
        />
        {timed ? <Stepper label="Minutes" value={minutes} onChange={touch(setMinutes)} min={1} max={600} step={5} format={(n) => `${n} min`} /> : null}
      </View>
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Difficulty" />
        <SegmentedControl
          accessibilityLabel="Difficulty"
          value={difficulty}
          onChange={touch(setDifficulty)}
          options={[
            { value: 'none', label: 'Not set' },
            { value: 'easy', label: 'Easy' },
            { value: 'medium', label: 'Medium' },
            { value: 'hard', label: 'Hard' },
            { value: 'mixed', label: 'Mixed' },
          ]}
        />
      </View>
    </FormSheet>
  );
}
