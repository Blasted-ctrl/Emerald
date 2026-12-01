import { useState } from 'react';

import { DateTimeField, FieldLabel, FormSheet, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { studySessionsRepo } from '@/database/repositories/studySessions';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showToast } from '@/stores/overlayStore';
import { formatDuration } from '@/utils/date';

/** Log study time that happened away from the timer (library, lecture review, etc.). */
export function SessionFormScreen() {
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const now = useNow(1000);
  const [courseId, setCourseId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(() => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() - 1);
    return d.getTime();
  });
  const [minutes, setMinutes] = useState('60');
  const [goal, setGoal] = useState('');
  const [dirty, setDirty] = useState(false);

  const mins = Number(minutes);
  const valid = Number.isInteger(mins) && mins > 0 && mins <= 16 * 60 && startedAt != null;
  const endsAt = startedAt != null && valid ? startedAt + mins * 60_000 : null;
  const inFuture = endsAt != null && endsAt > now + 60_000;

  const save = async () => {
    if (!valid || startedAt == null) throw new Error('Enter a duration between 1 and 960 minutes');
    if (inFuture) throw new Error('A logged session cannot end in the future');
    await mutate(['sessions'], () =>
      studySessionsRepo.create(db(), {
        courseId,
        kind: 'manual',
        startedAt,
        endedAt: startedAt + mins * 60_000,
        durationSeconds: mins * 60,
        goal,
      }),
    );
    showToast({ message: `Logged ${formatDuration(mins * 60)}` });
  };

  const touch = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
  };

  return (
    <FormSheet title="Log study time" saveLabel="Log time" onSave={save} canSave={valid && !inFuture} dirty={dirty}>
      <CoursePicker courses={courses.data ?? []} value={courseId} onChange={(v) => touch(setCourseId)(v)} allowNone />
      <DateTimeField label="Started" value={startedAt} onChange={touch(setStartedAt)} allowClear={false} />
      <TextField
        label="Duration"
        value={minutes}
        onChangeText={touch(setMinutes)}
        keyboardType="number-pad"
        helper="Minutes"
        error={minutes && !valid ? 'Enter whole minutes between 1 and 960' : null}
      />
      <TextField label="What did you work on" value={goal} onChangeText={touch(setGoal)} placeholder="Reviewed lecture 7 notes" />
      <FieldLabel label="Counts toward" />
      <Text variant="small" tone="secondary">
        {inFuture
          ? 'This would end in the future. Adjust the start time or duration.'
          : 'Today’s goal, the weekly chart and the course’s study time'}
      </Text>
    </FormSheet>
  );
}
