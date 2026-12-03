import { Check, Lightbulb, Play, RotateCcw, X } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { labRepo } from '@/database/repositories/lab';
import { showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconStroke, radius, space } from '@/theme/tokens';

import {
  gradePrediction,
  MIN_REASON_WORDS,
  predictionLabel,
  predictionParams,
  predictionTask,
  reasonIsSubstantive,
  type Grade,
  type Outcome,
  type Prediction,
  type PredictionSpec,
} from './prediction';
import type { Visualization } from './schema';
import { labMutate } from './store';
import { ChoiceList, Readout } from './ui/Panel';

export type PredictionStage = 'idle' | 'predicting' | 'revealed';

type Result = { id: string; spec: PredictionSpec; prediction: Prediction; outcome: Outcome; grade: Grade; reason: string };

/**
 * Predict, run, compare, explain. While predicting, the experiment hides its
 * results (the parent passes `hidden` to the renderer); Run records the
 * prediction with the engine's outcome and reveals both.
 */
export function PredictionPanel({
  viz,
  stage,
  onStageChange,
}: {
  viz: Visualization;
  stage: PredictionStage;
  onStageChange: (s: PredictionStage) => void;
}) {
  const { colors } = useTheme();
  const task = predictionTask(viz);
  const [choice, setChoice] = useState<string | null>(null);
  const [numberText, setNumberText] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [explanation, setExplanation] = useState('');
  const [explanationSaved, setExplanationSaved] = useState(false);

  if (!task) return null;
  const { spec } = task;
  const numberValue = Number(numberText);
  const answered = spec.kind === 'choice' ? choice != null && spec.options.some((o) => o.value === choice) : numberText.trim() !== '' && Number.isFinite(numberValue);
  const reasoned = reasonIsSubstantive(reason);

  const start = () => {
    setChoice(null);
    setNumberText('');
    setReason('');
    setResult(null);
    setExplanation('');
    setExplanationSaved(false);
    onStageChange('predicting');
  };

  const run = async () => {
    // Graded against the experiment as it stands now, with the same engines that draw it.
    const now = predictionTask(viz);
    if (!now || !answered || !reasoned) return;
    const prediction: Prediction = now.spec.kind === 'choice' ? { value: choice! } : { value: numberValue };
    const grade = gradePrediction(now.spec, prediction, now.outcome);
    setBusy(true);
    try {
      const id = await labMutate(() =>
        labRepo.recordPrediction(db(), {
          kind: viz.type,
          params: { ...predictionParams(viz), question: now.spec.id },
          prediction: { ...prediction, label: predictionLabel(now.spec, prediction) },
          reason: reason.trim(),
          outcome: { value: now.outcome.value, label: now.outcome.label },
          correct: grade.correct,
        }),
      );
      setResult({ id, spec: now.spec, prediction, outcome: now.outcome, grade, reason: reason.trim() });
      onStageChange('revealed');
    } catch (e) {
      showError(e, 'Could not record the prediction');
    } finally {
      setBusy(false);
    }
  };

  const saveExplanation = async () => {
    if (!result || !explanation.trim()) return;
    try {
      await labMutate(() => labRepo.setExplanation(db(), result.id, explanation.trim()));
      setExplanationSaved(true);
      showToast({ message: 'Explanation saved' });
    } catch (e) {
      showError(e, 'Could not save the explanation');
    }
  };

  if (stage === 'idle' || (stage === 'revealed' && !result)) {
    return (
      <Card style={styles.card}>
        <View style={styles.head}>
          <Lightbulb size={18} color={colors.accent} strokeWidth={iconStroke} />
          <Text variant="label" accessibilityRole="header">
            Prediction Lab
          </Text>
        </View>
        <Text variant="small" tone="secondary">
          {spec.question} Commit to an answer and a reason before you see the result.
        </Text>
        <Button label="Make a prediction" icon={Lightbulb} variant="primary" onPress={start} />
      </Card>
    );
  }

  if (stage === 'predicting') {
    return (
      <Card style={[styles.card, { borderColor: colors.primary }]}>
        <View style={styles.head}>
          <Lightbulb size={18} color={colors.accent} strokeWidth={iconStroke} />
          <Text variant="label" accessibilityRole="header">
            Your prediction
          </Text>
        </View>
        <Text variant="body">{spec.question}</Text>
        {spec.kind === 'choice' ? (
          <ChoiceList accessibilityLabel={spec.question} options={spec.options} value={choice} onChange={setChoice} />
        ) : (
          <TextField
            label={`Your answer (${spec.unit})`}
            value={numberText}
            onChangeText={setNumberText}
            keyboardType="numbers-and-punctuation"
            error={numberText.trim() && !Number.isFinite(numberValue) ? 'Enter a number' : null}
            helper={spec.tolerance > 0 ? `Counted as right within ${spec.tolerance} ${spec.unit}` : 'Exact answer'}
          />
        )}
        <TextField
          label="Why do you expect that?"
          value={reason}
          onChangeText={setReason}
          maxLength={300}
          helper={`One line, at least ${MIN_REASON_WORDS} words. The reason is what you learn from.`}
          returnKeyType="done"
        />
        <View style={styles.row}>
          <Button label="Cancel" variant="ghost" onPress={() => onStageChange('idle')} />
          <Button label="Run" icon={Play} variant="primary" disabled={!answered || !reasoned} loading={busy} onPress={run} style={{ flex: 1 }} />
        </View>
      </Card>
    );
  }

  // Revealed.
  const r = result!;
  const right = r.grade.correct;
  const Icon = right ? Check : X;
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <View style={[styles.badge, { backgroundColor: right ? colors.accentSoft : colors.raised, borderColor: right ? colors.primary : colors.hairlineStrong }]}>
          <Icon size={14} color={right ? colors.accent : colors.textSecondary} strokeWidth={iconStroke} />
        </View>
        <Text variant="label" accessibilityRole="header" accessibilityLiveRegion="polite">
          {right ? 'Your prediction matched' : 'It came out differently'}
        </Text>
      </View>
      <Readout
        rows={[
          { label: 'You predicted', value: predictionLabel(r.spec, r.prediction) },
          { label: 'Result', value: r.outcome.label, key: true },
          ...(r.grade.error != null && !right ? [{ label: 'Off by', value: `${r.grade.error > 0 ? '+' : ''}${Number(r.grade.error.toPrecision(4))} ${r.spec.kind === 'number' ? r.spec.unit : ''}`.trim() }] : []),
        ]}
      />
      <View style={{ gap: space[1] }}>
        <Text variant="caption" tone="muted">
          Your reason
        </Text>
        <Text variant="small" tone="secondary">
          {r.reason}
        </Text>
      </View>
      <View style={{ gap: space[1] }}>
        <Text variant="caption" tone="muted">
          Why it came out this way
        </Text>
        <Text variant="small">{r.outcome.why}</Text>
      </View>
      <TextField
        label={right ? 'Did your reason hold up? (optional)' : 'What did your reasoning miss?'}
        value={explanation}
        onChangeText={(s) => {
          setExplanation(s);
          setExplanationSaved(false);
        }}
        maxLength={500}
        multiline
      />
      <Button label={explanationSaved ? 'Explanation saved' : 'Save explanation'} size="sm" disabled={!explanation.trim() || explanationSaved} onPress={saveExplanation} />
      <View style={styles.row}>
        <Button label="Done" variant="ghost" onPress={() => onStageChange('idle')} />
        <Button label="Predict again" icon={RotateCcw} onPress={start} style={{ flex: 1 }} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[3], padding: space[4] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  row: { flexDirection: 'row', gap: space[2], alignItems: 'center' },
  badge: { width: 24, height: 24, borderRadius: radius.sm, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
