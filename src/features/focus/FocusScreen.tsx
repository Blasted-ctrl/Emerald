import { Maximize2, Minimize2, Pause, Play, SkipForward, Square, Timer, Trash } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Button,
  Card,
  CourseTab,
  Divider,
  EmptyState,
  FieldLabel,
  IconButton,
  Screen,
  SectionHeader,
  SegmentedControl,
  Text,
  TextField,
} from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { studySessionsRepo } from '@/database/repositories/studySessions';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { useFocusStore } from '@/stores/focusStore';
import { confirm, showError } from '@/stores/overlayStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, radius, space } from '@/theme/tokens';
import { format, formatDuration } from '@/utils/date';

import { useFocusReadout } from './FocusIndicator';
import { elapsedMs, type FocusMode } from './timer';

export function FocusScreen() {
  const active = useFocusStore((s) => s.active);
  const { isTablet } = useLayout();
  return (
    <Screen title="Focus" subtitle="Timed blocks are logged as study sessions when they finish">
      <View style={[styles.columns, !isTablet && styles.stack]}>
        <View style={styles.main}>{active ? <RunningPanel /> : <SetupPanel />}</View>
        <View style={styles.side}>
          <History />
        </View>
      </View>
    </Screen>
  );
}

function SetupPanel() {
  const focusDefaults = useSettingsStore((s) => s.settings.focus);
  const update = useSettingsStore((s) => s.update);
  const start = useFocusStore((s) => s.start);
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const [mode, setMode] = useState<FocusMode>('pomodoro');
  const [courseId, setCourseId] = useState<string | null>(null);
  const [goal, setGoal] = useState('');
  const [starting, setStarting] = useState(false);

  const setMinutes = (key: 'workMinutes' | 'breakMinutes' | 'longBreakMinutes', minutes: number) =>
    update('focus', { ...focusDefaults, [key]: Math.max(1, Math.round(minutes)) }).catch(showError);

  return (
    <Card style={{ gap: space[5] }}>
      <SegmentedControl
        accessibilityLabel="Timer mode"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'pomodoro', label: 'Pomodoro' },
          { value: 'stopwatch', label: 'Stopwatch' },
        ]}
      />
      <CoursePicker courses={courses.data ?? []} value={courseId} onChange={setCourseId} allowNone />
      <TextField label="Session goal" value={goal} onChangeText={setGoal} placeholder="Finish problems 4.1 to 4.6" />
      {mode === 'pomodoro' ? (
        <View style={{ gap: space[3] }}>
          <FieldLabel label="Durations" hint="Saved as your defaults" />
          <TimeStepperMinutes label="Focus" minutes={focusDefaults.workMinutes} onChange={(m) => setMinutes('workMinutes', m)} />
          <TimeStepperMinutes label="Break" minutes={focusDefaults.breakMinutes} onChange={(m) => setMinutes('breakMinutes', m)} />
          <TimeStepperMinutes label="Long" minutes={focusDefaults.longBreakMinutes} onChange={(m) => setMinutes('longBreakMinutes', m)} />
          <Text variant="caption" tone="muted">
            A long break follows every {focusDefaults.cyclesBeforeLongBreak} focus blocks
          </Text>
        </View>
      ) : (
        <Text variant="small" tone="secondary">
          The stopwatch runs until you stop it. Sessions shorter than a minute are not logged.
        </Text>
      )}
      <Button
        label={mode === 'pomodoro' ? `Start ${focusDefaults.workMinutes} min focus` : 'Start stopwatch'}
        icon={Play}
        variant="primary"
        loading={starting}
        onPress={async () => {
          setStarting(true);
          try {
            await start({ mode, courseId, goal, config: focusDefaults });
          } catch (e) {
            showError(e);
          } finally {
            setStarting(false);
          }
        }}
      />
    </Card>
  );
}

/** Minute-based stepper reusing the time stepper layout (value shown as duration). */
function TimeStepperMinutes({ label, minutes, onChange }: { label: string; minutes: number; onChange: (m: number) => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.minuteRow}>
      <Text variant="label" tone="secondary" style={{ width: 56 }}>
        {label}
      </Text>
      <View style={[styles.minuteStepper, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
        <Button label="−5" size="sm" variant="ghost" onPress={() => onChange(Math.max(1, minutes - 5))} accessibilityHint={`Shorten ${label} by 5 minutes`} />
        <Text variant="bodyMedium" tabular align="center" style={{ minWidth: 72 }}>
          {minutes} min
        </Text>
        <Button label="+5" size="sm" variant="ghost" onPress={() => onChange(Math.min(240, minutes + 5))} accessibilityHint={`Lengthen ${label} by 5 minutes`} />
      </View>
    </View>
  );
}

function RunningPanel() {
  const { colors } = useTheme();
  const readout = useFocusReadout();
  const { pause, resume, skip, stop } = useFocusStore();
  const courses = useQuery(() => coursesRepo.list(db(), { includeArchived: true }), ['courses']);
  const [immersive, setImmersive] = useState(false);
  if (!readout) return null;
  const { active } = readout;
  const course = courses.data?.find((c) => c.id === active.courseId);
  const progress =
    active.phaseDurationMs != null ? Math.min(1, elapsedMs(active, readout.now) / active.phaseDurationMs) : null;

  const onStop = async () => {
    const ok = await confirm({
      title: 'End this session?',
      message:
        active.phase === 'work'
          ? 'Time focused so far is logged if it is at least one minute.'
          : 'You are on a break. Nothing more will be logged.',
      confirmLabel: 'End session',
    });
    if (ok) stop().catch(showError);
  };

  const controls = (
    <View style={styles.controls}>
      <Button
        label={readout.paused ? 'Resume' : 'Pause'}
        icon={readout.paused ? Play : Pause}
        variant="primary"
        onPress={() => (readout.paused ? resume() : pause()).catch(showError)}
      />
      {active.mode === 'pomodoro' ? (
        <Button label={active.phase === 'work' ? 'Skip to break' : 'Skip break'} icon={SkipForward} onPress={() => skip().catch(showError)} />
      ) : null}
      <Button label="End" icon={Square} variant="ghost" onPress={onStop} />
    </View>
  );

  return (
    <>
      <Card style={{ gap: space[5] }}>
        <View style={styles.runningHead}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="label" tone="accent">
              {readout.label}
              {active.mode === 'pomodoro' ? `  ·  block ${active.cycle + (active.phase === 'work' ? 1 : 0)}` : ''}
            </Text>
            {course ? (
              <View style={styles.courseLine}>
                <CourseTab color={course.color} height={16} />
                <Text variant="small" tone="secondary">
                  {course.name}
                </Text>
              </View>
            ) : null}
          </View>
          <IconButton icon={Maximize2} label="Distraction-free view" onPress={() => setImmersive(true)} />
        </View>
        <Text style={styles.clock} tabular accessibilityRole="timer">
          {readout.clock}
        </Text>
        {progress != null ? (
          <View style={[styles.track, { backgroundColor: colors.raised }]}>
            <View style={[styles.fill, { width: `${progress * 100}%`, backgroundColor: active.phase === 'work' ? colors.primary : colors.textMuted }]} />
          </View>
        ) : null}
        {active.goal ? (
          <Text variant="body" tone="secondary">
            {active.goal}
          </Text>
        ) : null}
        {controls}
      </Card>
      <Immersive visible={immersive} onClose={() => setImmersive(false)} clock={readout.clock} label={readout.label} goal={active.goal}>
        {controls}
      </Immersive>
    </>
  );
}

function Immersive({
  visible,
  onClose,
  clock,
  label,
  goal,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  clock: string;
  label: string;
  goal: string;
  children: React.ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.immersive, { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.immersiveClose}>
          <IconButton icon={Minimize2} label="Leave distraction-free view" onPress={onClose} />
        </View>
        <View style={styles.immersiveBody}>
          <Text variant="label" tone="accent">
            {label}
          </Text>
          <Text style={[styles.clock, styles.clockLarge]} tabular accessibilityRole="timer">
            {clock}
          </Text>
          {goal ? (
            <Text variant="title" tone="secondary" align="center" style={{ maxWidth: 560 }}>
              {goal}
            </Text>
          ) : null}
          <View style={{ marginTop: space[8] }}>{children}</View>
        </View>
      </View>
    </Modal>
  );
}

function History() {
  const { data } = useQuery(() => studySessionsRepo.recent(db(), 15), ['sessions', 'courses']);
  return (
    <Card>
      <SectionHeader title="Recent sessions" />
      {data?.length ? (
        data.map((s, i) => (
          <View key={s.id}>
            {i > 0 ? <Divider /> : null}
            <View style={styles.historyRow}>
              {s.courseColor ? <CourseTab color={s.courseColor} height={32} /> : <View style={{ width: 3 }} />}
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="body" numberOfLines={1}>
                  {s.goal || s.courseName || 'Unfiled session'}
                </Text>
                <Text variant="small" tone="secondary" numberOfLines={1}>
                  {[format.dateTime(s.startedAt), s.kind === 'manual' ? 'Logged manually' : s.completed ? null : 'Ended early']
                    .filter(Boolean)
                    .join('  ·  ')}
                </Text>
              </View>
              <Text variant="mono" tone="secondary" tabular>
                {formatDuration(s.durationSeconds)}
              </Text>
              <IconButton
                icon={Trash}
                label="Delete session"
                size={32}
                onPress={async () => {
                  const ok = await confirm({
                    title: 'Delete this session?',
                    message: `${formatDuration(s.durationSeconds)} will be removed from your study totals. This cannot be undone.`,
                    confirmLabel: 'Delete',
                    destructive: true,
                  });
                  if (ok) mutate(['sessions'], () => studySessionsRepo.remove(db(), s.id)).catch(showError);
                }}
              />
            </View>
          </View>
        ))
      ) : (
        <EmptyState compact icon={Timer} title="No sessions yet" body="Finished focus blocks are listed here." />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', gap: space[6], alignItems: 'flex-start' },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  main: { flex: 3, minWidth: 0, alignSelf: 'stretch' },
  side: { flex: 2, minWidth: 0, alignSelf: 'stretch' },
  minuteRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  minuteStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 2,
  },
  runningHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  courseLine: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  clock: { fontFamily: fontFamily.monoMedium, fontSize: 72, lineHeight: 80 },
  clockLarge: { fontSize: 120, lineHeight: 132 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  controls: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56 },
  immersive: { flex: 1 },
  immersiveClose: { alignItems: 'flex-end', padding: space[4] },
  immersiveBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[3], padding: space[8] },
});
