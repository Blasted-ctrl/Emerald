import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CalendarPlus } from 'lucide-react-native';

import { Button, DateTimeField, FormSheet, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { examsRepo, validateExam } from '@/database/repositories/exams';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showToast } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';
import type { Course, Exam } from '@/types/models';
import { addDays, atMinutes } from '@/utils/date';

/** Empty -> null, a number -> number, anything else -> NaN (reported as an error). */
export function parseOptionalNumber(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

export function ExamFormScreen() {
  const { id, courseId } = useLocalSearchParams<{ id?: string; courseId?: string }>();
  const router = useRouter();
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const existing = useQuery(async () => (id ? examsRepo.get(db(), id) : null), [], [id]);

  if (courses.loading || existing.loading) return null;
  if (!courses.data?.length) {
    return (
      <FormSheet title="New exam" saveLabel="Add a course" onSave={() => router.replace('/course-form')}>
        <Text tone="secondary">Exams belong to a course. Add your first course, then come back here.</Text>
      </FormSheet>
    );
  }
  if (id && !existing.data) {
    return (
      <FormSheet title="Exam not found" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">This exam no longer exists.</Text>
      </FormSheet>
    );
  }
  return <ExamForm key={id ?? 'new'} courses={courses.data} initial={existing.data ?? null} presetCourseId={courseId ?? null} />;
}

function ExamForm({ courses, initial, presetCourseId }: { courses: Course[]; initial: Exam | null; presetCourseId: string | null }) {
  const router = useRouter();
  const [courseId, setCourseId] = useState<string | null>(
    initial?.courseId ?? presetCourseId ?? (courses.length === 1 ? courses[0]!.id : null),
  );
  const [title, setTitle] = useState(initial?.title ?? '');
  const [startsAt, setStartsAt] = useState<number | null>(() => initial?.startsAt ?? atMinutes(addDays(Date.now(), 14), 9 * 60));
  const [duration, setDuration] = useState(initial?.durationMinutes != null ? String(initial.durationMinutes) : '');
  const [location, setLocation] = useState(initial?.location ?? '');
  const [weight, setWeight] = useState(initial?.weightPercent != null ? String(initial.weightPercent) : '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [dirty, setDirty] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  const touch = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
  };

  const input = {
    courseId: courseId ?? '',
    title,
    startsAt: startsAt ?? NaN,
    durationMinutes: parseOptionalNumber(duration),
    location,
    weightPercent: parseOptionalNumber(weight),
    notes,
  };
  const problem =
    Number.isNaN(input.durationMinutes) || Number.isNaN(input.weightPercent)
      ? 'Use numbers for duration and weight'
      : validateExam(input);
  const error = showErrors ? problem : null;

  const save = async () => {
    setShowErrors(true);
    if (problem) throw new Error(problem);
    await mutate(['exams'], async () => {
      if (initial) await examsRepo.update(db(), initial.id, input);
      else {
        await examsRepo.create(db(), input);
        showToast({ message: `${title.trim()} scheduled` });
      }
    });
  };

  return (
    <FormSheet
      title={initial ? 'Edit exam' : 'New exam'}
      saveLabel={initial ? 'Save' : 'Add exam'}
      onSave={save}
      canSave={title.trim().length > 0 && !!courseId && startsAt != null}
      dirty={dirty}
      onDelete={
        initial
          ? async () => {
              const ok = await confirm({
                title: `Delete ${initial.title}?`,
                message: 'This cannot be undone.',
                confirmLabel: 'Delete',
                destructive: true,
              });
              if (!ok) return false;
              await mutate(['exams'], () => examsRepo.remove(db(), initial.id));
              return true;
            }
          : undefined
      }
    >
      <TextField label="Title" required value={title} onChangeText={touch(setTitle)} placeholder="Midterm 1" autoFocus={!initial} />
      <CoursePicker courses={courses} value={courseId} onChange={(v) => touch(setCourseId)(v)} />
      <DateTimeField
        label="Date and time"
        required
        value={startsAt}
        onChange={touch(setStartsAt)}
        allowClear={false}
        defaultMinutes={9 * 60}
      />
      <View style={styles.row}>
        <TextField
          label="Duration"
          value={duration}
          onChangeText={touch(setDuration)}
          keyboardType="number-pad"
          placeholder="90"
          helper="Minutes"
          containerStyle={styles.col}
        />
        <TextField
          label="Weight"
          value={weight}
          onChangeText={touch(setWeight)}
          keyboardType="decimal-pad"
          placeholder="25"
          helper="Percent of final grade"
          containerStyle={styles.col}
        />
      </View>
      <TextField label="Location" value={location} onChangeText={touch(setLocation)} placeholder="Room or building" />
      <TextField label="Notes" value={notes} onChangeText={touch(setNotes)} multiline placeholder="Chapters 1 to 4, formula sheet allowed" />
      {initial ? (
        <Button
          label="Plan study sessions"
          icon={CalendarPlus}
          onPress={() => router.push({ pathname: '/study-plan', params: { examId: initial.id } })}
        />
      ) : null}
      {error ? (
        <Text variant="small" tone="danger">
          {error}
        </Text>
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space[3], flexWrap: 'wrap' },
  col: { flex: 1, minWidth: 160 },
});
