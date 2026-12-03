import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, DateTimeField, FieldLabel, FormSheet, PressableScale, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { EVENT_KINDS, eventsRepo, type CalendarEvent, type EventInput, type EventKind } from '@/database/repositories/events';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { useQuery } from '@/hooks/useQuery';
import { refreshReminders } from '@/services/reminders';
import { mutate } from '@/stores/dataStore';
import { confirm, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { Course } from '@/types/models';
import { addDays, atMinutes, format, minutesOfDay, startOfDay, weekdayNames } from '@/utils/date';

import { describeRecurrence, type Recurrence } from './recurrence';

export const REMINDER_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: 'None' },
  { value: 0, label: 'At start' },
  { value: 10, label: '10 min' },
  { value: 30, label: '30 min' },
  { value: 60, label: '1 hour' },
  { value: 24 * 60, label: '1 day' },
];

type Repeat = 'none' | Recurrence['freq'];
type Ends = 'never' | 'on' | 'after';
type Scope = 'one' | 'all';

export function EventFormScreen() {
  const { id, at, start } = useLocalSearchParams<{ id?: string; at?: string; start?: string }>();
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const existing = useQuery(async () => (id ? eventsRepo.get(db(), id) : null), ['events'], [id]);
  if (courses.loading || existing.loading) return null;
  if (id && !existing.data) {
    return (
      <FormSheet title="Event not found" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">This event no longer exists.</Text>
      </FormSheet>
    );
  }
  const occurrence = at ? Number(at) : null;
  const prefill = start ? Number(start) : null;
  return (
    <EventForm
      key={`${id ?? 'new'}:${at ?? ''}`}
      courses={courses.data ?? []}
      initial={existing.data ?? null}
      occurrence={Number.isFinite(occurrence) ? occurrence : null}
      prefillStart={Number.isFinite(prefill) ? prefill : null}
    />
  );
}

function EventForm({
  courses,
  initial,
  occurrence,
  prefillStart,
}: {
  courses: Course[];
  initial: CalendarEvent | null;
  occurrence: number | null;
  prefillStart: number | null;
}) {
  const { colors } = useTheme();
  // When editing one occurrence of a series, the form shows that occurrence's time.
  const offset = initial && occurrence != null ? occurrence - initial.startsAt : 0;
  const [firstStart] = useState(() => (initial ? initial.startsAt + offset : (prefillStart ?? atMinutes(Date.now(), 18 * 60))));
  const [title, setTitle] = useState(initial?.title ?? '');
  const [kind, setKind] = useState<EventKind>(initial?.kind ?? 'study');
  const [courseId, setCourseId] = useState<string | null>(initial?.courseId ?? null);
  const [allDay, setAllDay] = useState(initial?.allDay ?? false);
  const [startsAt, setStartsAt] = useState<number | null>(firstStart);
  const [endsAt, setEndsAt] = useState<number | null>(initial ? (initial.endsAt == null ? null : initial.endsAt + offset) : firstStart + 3_600_000);
  const [repeat, setRepeat] = useState<Repeat>(initial?.recurrence?.freq ?? 'none');
  const [interval, setInterval_] = useState(initial?.recurrence?.interval ?? 1);
  const [weekdays, setWeekdays] = useState<number[]>(initial?.recurrence?.weekdays ?? [new Date(firstStart).getDay()]);
  const [ends, setEnds] = useState<Ends>(initial?.recurrence?.count ? 'after' : initial?.recurrence?.until != null ? 'on' : 'never');
  const [until, setUntil] = useState<number | null>(initial?.recurrence?.until ?? addDays(firstStart, 70));
  const [count, setCount] = useState(initial?.recurrence?.count ?? 10);
  const [reminder, setReminder] = useState<number | null>(initial ? initial.reminderMinutes : 10);
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const isSeries = !!initial?.recurrence && occurrence != null;
  const [scope, setScope] = useState<Scope>('all');
  const [dirty, setDirty] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  const touch = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
  };

  const recurrence: Recurrence | null =
    repeat === 'none'
      ? null
      : {
          freq: repeat,
          interval,
          weekdays: repeat === 'weekly' ? weekdays : undefined,
          until: ends === 'on' ? until : null,
          count: ends === 'after' ? count : null,
        };

  const normalised = (): Pick<EventInput, 'startsAt' | 'endsAt'> => {
    const s = startsAt ?? NaN;
    if (allDay) {
      const day = startOfDay(s);
      const lastDay = endsAt != null && endsAt > day ? startOfDay(endsAt) : day;
      return { startsAt: day, endsAt: addDays(lastDay, 1) };
    }
    return { startsAt: s, endsAt };
  };

  const input: EventInput = {
    courseId,
    title,
    kind,
    ...normalised(),
    allDay,
    recurrence,
    notes,
    reminderMinutes: reminder,
  };
  const problem = (() => {
    if (!title.trim()) return 'Give the event a title';
    if (startsAt == null) return 'Choose when it starts';
    if (input.endsAt != null && input.endsAt <= input.startsAt) return 'The end must be after the start';
    if (repeat === 'weekly' && !weekdays.length) return 'Pick at least one weekday';
    return null;
  })();

  const save = async () => {
    setShowErrors(true);
    if (problem) throw new Error(problem);
    await mutate(['events'], async () => {
      if (!initial) {
        await eventsRepo.create(db(), input);
        showToast({ message: `${title.trim()} added` });
      } else if (isSeries && scope === 'one') {
        await eventsRepo.detachOccurrence(db(), initial.id, occurrence!, { ...input, recurrence: null });
      } else {
        // Editing the series from one occurrence moves the whole series by the same amount.
        await eventsRepo.update(db(), initial.id, {
          ...input,
          startsAt: input.startsAt - (isSeries ? offset : 0),
          endsAt: input.endsAt == null ? null : input.endsAt - (isSeries ? offset : 0),
        });
      }
    });
    refreshReminders().catch(() => undefined);
  };

  const remove = initial
    ? async () => {
        const one = isSeries && scope === 'one';
        const ok = await confirm({
          title: one ? 'Delete this occurrence?' : `Delete ${initial.title}?`,
          message: one
            ? `Only ${format.dateTime(occurrence!)} is removed; the rest of the series stays.`
            : initial.recurrence
              ? 'Every occurrence of this repeating event is deleted.'
              : 'This cannot be undone.',
          confirmLabel: 'Delete',
          destructive: true,
        });
        if (!ok) return false;
        await mutate(['events'], () => (one ? eventsRepo.excludeOccurrence(db(), initial.id, occurrence!) : eventsRepo.remove(db(), initial.id)));
        refreshReminders().catch(() => undefined);
        return true;
      }
    : undefined;

  const names = weekdayNames('short');

  return (
    <FormSheet
      title={initial ? (initial.planExamId ? 'Study plan block' : 'Edit event') : 'New event'}
      saveLabel={initial ? 'Save' : 'Add event'}
      onSave={save}
      canSave={!!title.trim() && startsAt != null}
      dirty={dirty}
      onDelete={remove}
    >
      {isSeries ? (
        <View style={{ gap: space[2] }}>
          <FieldLabel label="Apply to" />
          <SegmentedControl<Scope>
            accessibilityLabel="Apply changes to"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'one', label: 'This event only' },
              { value: 'all', label: 'All events in the series' },
            ]}
          />
        </View>
      ) : null}
      <TextField label="Title" required value={title} onChangeText={touch(setTitle)} placeholder="Problem set group" autoFocus={!initial} />
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Type" />
        <SegmentedControl<EventKind> accessibilityLabel="Event type" value={kind} onChange={touch(setKind)} options={EVENT_KINDS} />
      </View>
      {courses.length ? <CoursePicker courses={courses} value={courseId} onChange={(v) => touch(setCourseId)(v)} allowNone /> : null}
      <View style={{ gap: space[2] }}>
        <FieldLabel label="All day" />
        <View style={{ width: 200 }}>
          <SegmentedControl<'no' | 'yes'>
            accessibilityLabel="All day"
            value={allDay ? 'yes' : 'no'}
            onChange={(v) => touch(setAllDay)(v === 'yes')}
            options={[
              { value: 'no', label: 'No' },
              { value: 'yes', label: 'Yes' },
            ]}
          />
        </View>
      </View>
      <View style={styles.row}>
        <View style={styles.col}>
          <DateTimeField
            label={allDay ? 'First day' : 'Starts'}
            required
            mode={allDay ? 'date' : 'datetime'}
            value={startsAt}
            allowClear={false}
            defaultMinutes={18 * 60}
            onChange={(v) => {
              // Keep the duration when the start moves.
              if (v != null && startsAt != null && endsAt != null) setEndsAt(v + (endsAt - startsAt));
              touch(setStartsAt)(v);
            }}
          />
        </View>
        <View style={styles.col}>
          <DateTimeField
            label={allDay ? 'Last day' : 'Ends'}
            mode={allDay ? 'date' : 'datetime'}
            value={endsAt}
            defaultMinutes={startsAt != null ? Math.min(23 * 60 + 59, minutesOfDay(startsAt) + 60) : 19 * 60}
            onChange={touch(setEndsAt)}
          />
        </View>
      </View>

      <View style={{ gap: space[2] }}>
        <FieldLabel label="Repeat" />
        <SegmentedControl<Repeat>
          accessibilityLabel="Repeat"
          value={repeat}
          onChange={(v) => {
            touch(setRepeat)(v);
            if (v === 'weekly' && startsAt != null && !weekdays.length) setWeekdays([new Date(startsAt).getDay()]);
          }}
          options={[
            { value: 'none', label: 'Never' },
            { value: 'daily', label: 'Daily' },
            { value: 'weekly', label: 'Weekly' },
            { value: 'monthly', label: 'Monthly' },
          ]}
        />
      </View>
      {repeat !== 'none' ? (
        <View style={[styles.repeatBox, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
          <View style={styles.inline}>
            <Text variant="body">Every</Text>
            <Button label="−" size="sm" onPress={() => touch(setInterval_)(Math.max(1, interval - 1))} accessibilityHint="Repeat less often" />
            <Text variant="bodyMedium" tabular style={{ minWidth: 24, textAlign: 'center' }}>
              {interval}
            </Text>
            <Button label="+" size="sm" onPress={() => touch(setInterval_)(Math.min(52, interval + 1))} accessibilityHint="Repeat more rarely" />
            <Text variant="body">{repeat === 'daily' ? (interval === 1 ? 'day' : 'days') : repeat === 'weekly' ? (interval === 1 ? 'week' : 'weeks') : interval === 1 ? 'month' : 'months'}</Text>
          </View>
          {repeat === 'weekly' ? (
            <View style={styles.weekdays}>
              {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                const on = weekdays.includes(d);
                return (
                  <PressableScale
                    key={d}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={weekdayNames('long')[d]}
                    onPress={() => touch(setWeekdays)(on ? weekdays.filter((x) => x !== d) : [...weekdays, d].sort())}
                    style={[styles.wd, { backgroundColor: on ? colors.accentSoft : colors.surface, borderColor: on ? colors.accent : colors.hairline }]}
                  >
                    <Text variant="label" tone={on ? 'accent' : 'secondary'}>
                      {names[d]}
                    </Text>
                  </PressableScale>
                );
              })}
            </View>
          ) : null}
          <SegmentedControl<Ends>
            accessibilityLabel="Repeat ends"
            value={ends}
            onChange={touch(setEnds)}
            options={[
              { value: 'never', label: 'No end' },
              { value: 'on', label: 'Until a date' },
              { value: 'after', label: 'A number of times' },
            ]}
          />
          {ends === 'on' ? <DateTimeField label="Last date" mode="date" value={until} onChange={touch(setUntil)} allowClear={false} /> : null}
          {ends === 'after' ? (
            <View style={styles.inline}>
              <Button label="−" size="sm" onPress={() => touch(setCount)(Math.max(1, count - 1))} accessibilityHint="Fewer times" />
              <Text variant="bodyMedium" tabular style={{ minWidth: 32, textAlign: 'center' }}>
                {count}
              </Text>
              <Button label="+" size="sm" onPress={() => touch(setCount)(Math.min(500, count + 1))} accessibilityHint="More times" />
              <Text variant="body">times</Text>
            </View>
          ) : null}
          <Text variant="small" tone="secondary">
            {describeRecurrence(recurrence, input.startsAt, format.shortDate)}
          </Text>
        </View>
      ) : null}

      <View style={{ gap: space[2] }}>
        <FieldLabel label="Reminder" />
        <View style={styles.weekdays}>
          {REMINDER_OPTIONS.map((o) => {
            const on = reminder === o.value;
            return (
              <PressableScale
                key={o.label}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                onPress={() => touch(setReminder)(o.value)}
                style={[styles.chip, { backgroundColor: on ? colors.accentSoft : colors.raised, borderColor: on ? colors.accent : colors.hairline }]}
              >
                <Text variant="label" tone={on ? 'accent' : 'secondary'}>
                  {o.label}
                </Text>
              </PressableScale>
            );
          })}
        </View>
      </View>
      <TextField label="Notes" value={notes} onChangeText={touch(setNotes)} multiline placeholder="Room, what to bring, what to cover" />
      {initial?.planExamId ? (
        <Button
          label={initial.doneAt ? 'Mark as not done' : 'Mark as done'}
          onPress={() => mutate(['events'], () => eventsRepo.setDone(db(), initial.id, !initial.doneAt)).then(() => setDirty(false))}
        />
      ) : null}
      {showErrors && problem ? (
        <Text variant="small" tone="danger">
          {problem}
        </Text>
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space[3], flexWrap: 'wrap' },
  col: { flex: 1, minWidth: 220 },
  repeatBox: { gap: space[3], padding: space[3], borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  inline: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  weekdays: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  wd: { minWidth: 48, height: 36, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[2] },
  chip: { minHeight: 36, paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'center' },
});
