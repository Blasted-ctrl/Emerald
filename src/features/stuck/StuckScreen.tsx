import { useRouter, type Href } from 'expo-router';
import { ChevronLeft, RotateCcw } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, FormSheet, Text, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { NO_OBSTACLE, step, STUCK_QUESTIONS, type Answer } from './diagnose';

/**
 * Offline Why am I stuck: one diagnostic question at a time, then the
 * obstacle named with concrete next actions. Nothing is stored unless the
 * student logs it in the mistake journal.
 */
export function StuckScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const [about, setAbout] = useState('');
  const [answers, setAnswers] = useState<Answer[]>([]);
  const state = step({ answers });
  const answer = (a: Answer) => setAnswers([...answers, a]);

  const diagnosis = 'done' in state ? state.diagnosis : null;
  const result = 'done' in state ? (diagnosis ?? NO_OBSTACLE) : null;

  return (
    <FormSheet title="Why am I stuck" saveLabel="Done" onSave={() => undefined}>
      {answers.length === 0 ? (
        <TextField
          label="What are you stuck on?"
          value={about}
          onChangeText={setAbout}
          placeholder="Problem 4.3, the integral with the square root"
          helper="Optional. Used if you log this in the mistake journal"
          multiline
        />
      ) : null}

      {'question' in state ? (
        <View style={{ gap: space[4] }}>
          <View style={styles.progressRow}>
            <Text variant="caption" tone="muted" tabular>
              Question {state.index + 1} of up to {STUCK_QUESTIONS.length}
            </Text>
            <View style={[styles.track, { backgroundColor: colors.raised }]}>
              <View style={[styles.fill, { width: `${(state.index / STUCK_QUESTIONS.length) * 100}%`, backgroundColor: colors.primary }]} />
            </View>
          </View>
          <Text variant="title" accessibilityRole="header" accessibilityLiveRegion="polite">
            {state.question.text}
          </Text>
          <View style={styles.answers}>
            <Button label="Yes" variant="primary" onPress={() => answer('yes')} />
            <Button label="No" onPress={() => answer('no')} />
            <Button label="Not sure" onPress={() => answer('unsure')} />
          </View>
          {answers.length ? (
            <Button label="Previous question" icon={ChevronLeft} variant="ghost" size="sm" onPress={() => setAnswers(answers.slice(0, -1))} style={{ alignSelf: 'flex-start', marginLeft: -space[3] }} />
          ) : null}
        </View>
      ) : result ? (
        <View style={{ gap: space[4] }} accessibilityLiveRegion="polite">
          <View style={[styles.result, { backgroundColor: colors.accentSoft }]}>
            <Text variant="caption" tone="accent">
              {diagnosis ? 'Likely obstacle' : 'Result'}
            </Text>
            <Text variant="title">{result.title}</Text>
            <Text variant="small" tone="secondary">
              {result.explanation}
            </Text>
          </View>
          <View style={{ gap: space[2] }}>
            <Text variant="label" tone="secondary">
              Try this, in order
            </Text>
            {result.actions.map((a, i) => (
              <View key={a} style={styles.action}>
                <Text variant="mono" tone="muted" style={{ width: 20 }}>
                  {i + 1}
                </Text>
                <Text variant="body" style={{ flex: 1 }}>
                  {a}
                </Text>
              </View>
            ))}
          </View>
          <View style={styles.answers}>
            {diagnosis?.link ? <Button label={diagnosis.link.label} variant="primary" onPress={() => router.replace(diagnosis.link!.pathname as Href)} /> : null}
            {diagnosis ? (
              <Button
                label="Log in the mistake journal"
                onPress={() =>
                  router.replace({
                    pathname: '/mistake-form',
                    params: { problem: about.trim(), errorType: diagnosis.errorType, cause: diagnosis.title },
                  })
                }
              />
            ) : (
              <Button label="Open the tutor" onPress={() => router.replace('/tutor')} />
            )}
            <Button label="Start over" icon={RotateCcw} variant="ghost" onPress={() => setAnswers([])} />
          </View>
        </View>
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  progressRow: { gap: space[2] },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  result: { borderRadius: radius.md, padding: space[4], gap: space[1] },
  action: { flexDirection: 'row', gap: space[2] },
});
