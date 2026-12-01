import { useLocalSearchParams } from 'expo-router';
import { Check, Plus, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CourseIcon } from '@/components/CourseIcon';
import {
  Button,
  FieldLabel,
  FormSheet,
  IconButton,
  PressableScale,
  SegmentedControl,
  Text,
  TextField,
  TimeStepper,
} from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo, validateCourseInput, validateMeeting, type MeetingInput } from '@/database/repositories/courses';
import { semestersRepo } from '@/database/repositories/semesters';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showToast } from '@/stores/overlayStore';
import { courseColors, defaultCourseColor } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, radius, space } from '@/theme/tokens';
import {
  COURSE_ICONS,
  type Course,
  type CourseIcon as CourseIconName,
  type CourseMeeting,
  type Semester,
  type SessionKind,
} from '@/types/models';
import { weekdayNames } from '@/utils/date';

import { deleteCourseWithConfirm } from './actions';

type DraftMeeting = MeetingInput & { key: string };

const KIND_OPTIONS: { value: SessionKind; label: string }[] = [
  { value: 'lecture', label: 'Lecture' },
  { value: 'lab', label: 'Lab' },
  { value: 'tutorial', label: 'Tutorial' },
  { value: 'seminar', label: 'Seminar' },
];

let draftSeq = 0;
const newMeeting = (weekday = 1): DraftMeeting => ({
  key: `m${++draftSeq}`,
  weekday,
  startMinute: 9 * 60,
  endMinute: 10 * 60 + 15,
  location: '',
  kind: 'lecture',
});

export function CourseFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useQuery(
    async () => {
      if (!id) return null;
      const [course, meetings] = await Promise.all([
        coursesRepo.get(db(), id),
        coursesRepo.listMeetings(db(), id),
      ]);
      return course ? { course, meetings } : null;
    },
    [],
    [id],
  );
  const semesters = useQuery(() => semestersRepo.list(db()), ['semesters']);

  if (existing.loading || semesters.loading) return null;
  if (id && !existing.data) {
    return (
      <FormSheet title="Course not found" onSave={() => undefined} saveLabel="Close">
        <Text tone="secondary">This course no longer exists.</Text>
      </FormSheet>
    );
  }
  return <CourseForm key={id ?? 'new'} initial={existing.data ?? null} semesters={semesters.data ?? []} />;
}

function CourseForm({
  initial,
  semesters,
}: {
  initial: { course: Course; meetings: CourseMeeting[] } | null;
  semesters: Semester[];
}) {
  const c = initial?.course;
  const id = c?.id;
  const editing = !!c;
  const [name, setName] = useState(c?.name ?? '');
  const [code, setCode] = useState(c?.code ?? '');
  const [professor, setProfessor] = useState(c?.professor ?? '');
  const [semester, setSemester] = useState(
    () => semesters.find((s) => s.id === c?.semesterId)?.name ?? '',
  );
  const [color, setColor] = useState<string>(c?.color ?? defaultCourseColor);
  const [icon, setIcon] = useState<CourseIconName>(c?.icon ?? 'book-open');
  const [meetings, setMeetings] = useState<DraftMeeting[]>(
    () => initial?.meetings.map((m) => ({ ...m, key: m.id })) ?? [],
  );
  const [dirty, setDirty] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  const touch = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
  };

  const input = { name, code, professor, color, icon };
  const nameError = showErrors ? validateCourseInput(input) : null;
  const meetingErrors = useMemo(
    () => new Map(meetings.map((m) => [m.key, validateMeeting(m)])),
    [meetings],
  );

  const save = async () => {
    setShowErrors(true);
    const error = validateCourseInput(input) ?? [...meetingErrors.values()].find(Boolean);
    if (error) throw new Error(error);
    await mutate(['courses', 'meetings', 'semesters'], async () => {
      const semesterId = semester.trim() ? (await semestersRepo.create(db(), semester)).id : null;
      const payload = { ...input, semesterId };
      const drafts = meetings.map(({ key: _key, ...m }) => m);
      if (id) {
        await coursesRepo.update(db(), id, payload);
        await coursesRepo.replaceMeetings(db(), id, drafts);
      } else {
        const created = await coursesRepo.create(db(), payload);
        await coursesRepo.replaceMeetings(db(), created.id, drafts);
        showToast({ message: `${created.name} added` });
      }
    });
  };

  const updateMeeting = (key: string, patch: Partial<MeetingInput>) => {
    setMeetings((ms) => ms.map((m) => (m.key === key ? { ...m, ...patch } : m)));
    setDirty(true);
  };

  return (
    <FormSheet
      title={editing ? 'Edit course' : 'New course'}
      saveLabel={editing ? 'Save' : 'Add course'}
      onSave={save}
      canSave={name.trim().length > 0}
      dirty={dirty}
      onDelete={c ? () => deleteCourseWithConfirm(c) : undefined}
      afterDeleteHref="/courses"
    >
      <TextField
        label="Name"
        required
        value={name}
        onChangeText={touch(setName)}
        placeholder="Differential Equations"
        autoFocus={!editing}
        error={nameError && !name.trim() ? nameError : null}
        returnKeyType="next"
      />
      <View style={styles.twoCol}>
        <TextField
          label="Code"
          value={code}
          onChangeText={touch(setCode)}
          placeholder="MATH 2414"
          autoCapitalize="characters"
          containerStyle={styles.col}
        />
        <TextField
          label="Professor"
          value={professor}
          onChangeText={touch(setProfessor)}
          placeholder="Dr. Rivera"
          containerStyle={styles.col}
        />
      </View>

      <View style={{ gap: space[2] }}>
        <TextField
          label="Semester"
          value={semester}
          onChangeText={touch(setSemester)}
          placeholder="Spring 2027"
          helper="Pick a recent one or type a new name"
        />
        {semesters.length ? (
          <View style={styles.wrap}>
            {semesters.slice(0, 6).map((s) => (
              <Chip key={s.id} label={s.name} selected={s.name === semester} onPress={() => touch(setSemester)(s.name)} />
            ))}
          </View>
        ) : null}
      </View>

      <ColorPicker value={color} onChange={touch(setColor)} />
      <IconPicker value={icon} color={color} onChange={touch(setIcon)} />

      <View style={{ gap: space[3] }}>
        <FieldLabel label="Weekly schedule" hint={meetings.length ? `${meetings.length} per week` : undefined} />
        {meetings.map((m) => (
          <MeetingEditor
            key={m.key}
            meeting={m}
            error={showErrors ? meetingErrors.get(m.key) ?? null : null}
            onChange={(patch) => updateMeeting(m.key, patch)}
            onRemove={() => {
              setMeetings((ms) => ms.filter((x) => x.key !== m.key));
              setDirty(true);
            }}
          />
        ))}
        <Button
          label="Add class time"
          icon={Plus}
          size="sm"
          onPress={() => {
            const last = meetings[meetings.length - 1];
            setMeetings((ms) => [
              ...ms,
              last ? { ...last, key: newMeeting().key, weekday: (last.weekday + 2) % 7 } : newMeeting(),
            ]);
            setDirty(true);
          }}
        />
      </View>
    </FormSheet>
  );
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? colors.accentSoft : colors.raised,
          borderColor: selected ? colors.accent : colors.hairline,
        },
      ]}
    >
      <Text variant="label" tone={selected ? 'accent' : 'secondary'}>
        {label}
      </Text>
    </PressableScale>
  );
}

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space[2] }}>
      <FieldLabel label="Colour" />
      <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Course colour">
        {courseColors.map((c) => {
          const selected = c.value.toLowerCase() === value.toLowerCase();
          return (
            <PressableScale
              key={c.id}
              accessibilityRole="radio"
              accessibilityLabel={c.label}
              accessibilityState={{ selected }}
              onPress={() => onChange(c.value)}
              style={[
                styles.swatchRing,
                { borderColor: selected ? colors.text : 'transparent' },
              ]}
            >
              <View style={[styles.swatch, { backgroundColor: c.value }]}>
                {selected ? <Check size={16} color="#FFFFFF" strokeWidth={2.25} /> : null}
              </View>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

function IconPicker({
  value,
  color,
  onChange,
}: {
  value: CourseIconName;
  color: string;
  onChange: (i: CourseIconName) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space[2] }}>
      <FieldLabel label="Icon" />
      <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Course icon">
        {COURSE_ICONS.map((name) => {
          const selected = name === value;
          return (
            <PressableScale
              key={name}
              accessibilityRole="radio"
              accessibilityLabel={name.replace(/-/g, ' ')}
              accessibilityState={{ selected }}
              onPress={() => onChange(name)}
              style={[
                styles.iconCell,
                {
                  backgroundColor: selected ? colors.raised : 'transparent',
                  borderColor: selected ? colors.hairlineStrong : colors.hairline,
                },
              ]}
            >
              <CourseIcon name={name} color={selected ? color : colors.textSecondary} size={iconSize.md} />
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

function MeetingEditor({
  meeting,
  error,
  onChange,
  onRemove,
}: {
  meeting: DraftMeeting;
  error: string | null;
  onChange: (patch: Partial<MeetingInput>) => void;
  onRemove: () => void;
}) {
  const { colors } = useTheme();
  const days = weekdayNames('short');
  // Monday-first order reads naturally for class schedules.
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <View style={[styles.meeting, { borderColor: error ? colors.danger : colors.hairline, backgroundColor: colors.background }]}>
      <View style={styles.meetingTop}>
        <View style={{ flex: 1 }}>
          <SegmentedControl
            accessibilityLabel="Day"
            value={meeting.weekday}
            onChange={(weekday) => onChange({ weekday })}
            options={order.map((d) => ({ value: d, label: days[d]!.slice(0, 2) }))}
          />
        </View>
        <IconButton icon={X} label="Remove class time" onPress={onRemove} size={36} />
      </View>
      <TimeStepper
        label="Start"
        minutes={meeting.startMinute}
        onChange={(startMinute) => {
          const length = meeting.endMinute - meeting.startMinute;
          onChange({ startMinute, endMinute: Math.min(1440, startMinute + Math.max(15, length)) });
        }}
      />
      <TimeStepper label="End" minutes={meeting.endMinute} min={15} max={1440} onChange={(endMinute) => onChange({ endMinute })} />
      <View style={styles.twoCol}>
        <View style={styles.col}>
          <SegmentedControl
            accessibilityLabel="Kind"
            value={meeting.kind}
            onChange={(kind) => onChange({ kind })}
            options={KIND_OPTIONS}
          />
        </View>
      </View>
      <TextField
        label="Location"
        value={meeting.location}
        onChangeText={(location) => onChange({ location })}
        placeholder="Room or link"
      />
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  twoCol: { flexDirection: 'row', gap: space[3], flexWrap: 'wrap' },
  col: { flex: 1, minWidth: 180 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    minHeight: 36,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  swatchRing: { padding: 2, borderRadius: radius.md + 2, borderWidth: 2 },
  swatch: { width: 36, height: 36, borderRadius: radius.md - 2, alignItems: 'center', justifyContent: 'center' },
  iconCell: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meeting: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: space[3], gap: space[3] },
  meetingTop: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
