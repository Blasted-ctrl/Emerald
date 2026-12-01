import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import {
  DateTimeField,
  FieldLabel,
  FormSheet,
  SegmentedControl,
  Text,
  TextField,
} from '@/components/ui';
import { db } from '@/database/client';
import { assignmentsRepo, validateAssignment } from '@/database/repositories/assignments';
import { coursesRepo } from '@/database/repositories/courses';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showToast } from '@/stores/overlayStore';
import type { Assignment, Course, Priority } from '@/types/models';
import { addDays, atMinutes } from '@/utils/date';

/** Loads what the form needs, then mounts it with initial values. */
export function AssignmentFormScreen() {
  const { id, courseId } = useLocalSearchParams<{ id?: string; courseId?: string }>();
  const router = useRouter();
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const existing = useQuery(async () => (id ? assignmentsRepo.get(db(), id) : null), [], [id]);

  if (courses.loading || existing.loading) return null;
  if (!courses.data?.length) {
    return (
      <FormSheet title="New assignment" saveLabel="Add a course" onSave={() => router.replace('/course-form')}>
        <Text tone="secondary">Assignments belong to a course. Add your first course, then come back here.</Text>
      </FormSheet>
    );
  }
  if (id && !existing.data) {
    return (
      <FormSheet title="Assignment not found" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">This assignment no longer exists.</Text>
      </FormSheet>
    );
  }
  return (
    <AssignmentForm
      key={id ?? 'new'}
      courses={courses.data}
      initial={existing.data ?? null}
      presetCourseId={courseId ?? null}
    />
  );
}

function AssignmentForm({
  courses,
  initial,
  presetCourseId,
}: {
  courses: Course[];
  initial: Assignment | null;
  presetCourseId: string | null;
}) {
  const [courseId, setCourseId] = useState<string | null>(
    initial?.courseId ?? presetCourseId ?? (courses.length === 1 ? courses[0]!.id : null),
  );
  const [title, setTitle] = useState(initial?.title ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [dueAt, setDueAt] = useState<number | null>(() =>
    initial ? initial.dueAt : atMinutes(addDays(Date.now(), 7), 23 * 60 + 59),
  );
  const [priority, setPriority] = useState<Priority>(initial?.priority ?? 1);
  const [dirty, setDirty] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  const touch = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
  };

  const input = { courseId: courseId ?? '', title, notes, dueAt, priority };
  const error = showErrors ? validateAssignment(input) : null;

  const save = async () => {
    setShowErrors(true);
    const problem = validateAssignment(input);
    if (problem) throw new Error(problem);
    await mutate(['assignments'], async () => {
      if (initial) await assignmentsRepo.update(db(), initial.id, input);
      else {
        await assignmentsRepo.create(db(), input);
        showToast({ message: `${title.trim()} added` });
      }
    });
  };

  return (
    <FormSheet
      title={initial ? 'Edit assignment' : 'New assignment'}
      saveLabel={initial ? 'Save' : 'Add assignment'}
      onSave={save}
      canSave={title.trim().length > 0 && !!courseId}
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
              await mutate(['assignments'], () => assignmentsRepo.remove(db(), initial.id));
              return true;
            }
          : undefined
      }
    >
      <TextField
        label="Title"
        required
        value={title}
        onChangeText={touch(setTitle)}
        placeholder="Problem set 5"
        autoFocus={!initial}
        error={error && !title.trim() ? error : null}
      />
      <CoursePicker
        courses={courses}
        value={courseId}
        onChange={(v) => touch(setCourseId)(v)}
        error={error && !courseId ? error : null}
      />
      <DateTimeField label="Due" value={dueAt} onChange={touch(setDueAt)} />
      <FieldLabel label="Priority" />
      <SegmentedControl
        accessibilityLabel="Priority"
        value={priority}
        onChange={touch(setPriority)}
        options={[
          { value: 0, label: 'Low' },
          { value: 1, label: 'Normal' },
          { value: 2, label: 'High' },
        ]}
      />
      <TextField
        label="Notes"
        value={notes}
        onChangeText={touch(setNotes)}
        multiline
        placeholder="Questions 3 to 9, show working"
      />
    </FormSheet>
  );
}
