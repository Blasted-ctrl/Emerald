import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FieldLabel, FormSheet, SegmentedControl, Text } from '@/components/ui';
import { db } from '@/database/client';
import { practiceRepo, type PracticeExamSummary } from '@/database/repositories/practice';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { Stepper } from './components';
import { examMeta } from './ExamCard';
import type { AttemptMode } from './model';

export function StartAttemptScreen() {
  const { examId } = useLocalSearchParams<{ examId: string }>();
  const { data, loading } = useQuery(() => practiceRepo.get(db(), examId), [], [examId]);
  if (loading) return null;
  if (!data || !data.questionCount) {
    return (
      <FormSheet title="Cannot start" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">{data ? 'Add at least one question to this exam first.' : 'This exam no longer exists.'}</Text>
      </FormSheet>
    );
  }
  return <StartForm key={data.id} exam={data} />;
}

const MODES: Record<AttemptMode, string> = {
  practice: 'Check each answer as you go and see the explanation right away.',
  simulation: 'Like the real exam: answers, correctness and your score stay hidden until you submit.',
};

function StartForm({ exam }: { exam: PracticeExamSummary }) {
  const { colors } = useTheme();
  const [mode, setMode] = useState<AttemptMode>('practice');
  const [timed, setTimed] = useState(exam.timeLimitMinutes != null);
  const [minutes, setMinutes] = useState(exam.timeLimitMinutes ?? Math.max(5, Math.min(180, exam.questionCount * 2)));

  const start = async () => {
    const id = await mutate(['practice'], () =>
      practiceRepo.startAttempt(db(), exam.id, { mode, timeLimitMinutes: timed ? minutes : null }),
    );
    return `/exams/attempt/${id}`;
  };

  return (
    <FormSheet title={`Start: ${exam.title}`} saveLabel="Start" onSave={start}>
      <Text variant="small" tone="secondary">
        {examMeta(exam)}
      </Text>
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Mode" />
        <SegmentedControl
          accessibilityLabel="Mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'practice', label: 'Practice' },
            { value: 'simulation', label: 'Simulation' },
          ]}
        />
        <Text variant="caption" tone="muted">
          {MODES[mode]}
        </Text>
      </View>
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Timing" />
        <SegmentedControl
          accessibilityLabel="Timing"
          value={timed ? 'timed' : 'untimed'}
          onChange={(v) => setTimed(v === 'timed')}
          options={[
            { value: 'untimed', label: 'Untimed' },
            { value: 'timed', label: 'Timed' },
          ]}
        />
        {timed ? (
          <>
            <Stepper label="Time limit" value={minutes} onChange={setMinutes} min={1} max={600} step={5} format={(n) => `${n} min`} />
            <Text variant="caption" tone="muted">
              The clock keeps running if you leave the exam. You are warned at 5 minutes and at 1 minute, and your answers are submitted when time runs out.
            </Text>
          </>
        ) : null}
      </View>
      {exam.openAttemptId ? (
        <View style={[styles.note, { backgroundColor: colors.raised }]}>
          <Text variant="small" tone="secondary">
            You have an unfinished attempt at this exam. Starting a new one keeps it; you can resume or discard it from the exam page.
          </Text>
        </View>
      ) : null}
      <Text variant="caption" tone="muted">
        Answers are saved as you go, so you can close the app and resume later.
      </Text>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  note: { borderRadius: radius.md, padding: space[3] },
});
