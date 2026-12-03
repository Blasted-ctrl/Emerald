import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check, X } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RichText } from '@/components/rich';
import { Button, Card, Screen, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { challengesRepo } from '@/database/repositories/challenges';
import { DrillGraph } from '@/features/drills/DrillGraph';
import { expectedText, parseNumber, scoreChoice, scoreEstimate, scoreNumeric } from '@/features/drills/scoring';
import type { DrillItem } from '@/features/drills/types';
import { Chip } from '@/features/practice/components';
import { mutate } from '@/stores/dataStore';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, space } from '@/theme/tokens';

import { CHALLENGE_CATEGORY_LABELS, dailyChallenge, dateKey, DIFFICULTIES, DIFFICULTY_LABELS, SOLVED_SHARE, type Difficulty } from './generators';

type Result = { item: DrillItem; outcome: number; response: string };

function categoryLabel(item: DrillItem): string {
  return CHALLENGE_CATEGORY_LABELS[item.category] ?? 'Choose a method';
}

/** Plays today's challenge at one difficulty and stores the score when it is finished. */
export function ChallengeSessionScreen() {
  const params = useLocalSearchParams<{ difficulty?: string }>();
  const difficulty: Difficulty = (DIFFICULTIES as readonly string[]).includes(params.difficulty ?? '') ? (params.difficulty as Difficulty) : 'easy';
  // Fixed when the screen opens, so a challenge started before midnight stays the same.
  const [day] = useState(() => dateKey(Date.now()));
  const [items] = useState(() => dailyChallenge(day, difficulty));
  const [results, setResults] = useState<Result[]>([]);
  const started = useRef<number | null>(null);
  const title = `${DIFFICULTY_LABELS[difficulty]} challenge`;

  const done = async (r: Result) => {
    if (started.current == null) started.current = Date.now();
    const next = [...results, r];
    if (next.length === items.length) {
      const score = next.reduce((a, x) => a + x.outcome, 0) / next.length;
      try {
        await mutate(['challenges'], () => challengesRepo.record(db(), { day, difficulty, score, items: next.length, durationMs: Date.now() - started.current! }));
      } catch (e) {
        showError(e, 'The result could not be saved');
      }
    }
    setResults(next);
  };

  if (results.length >= items.length) return <Summary title={title} results={results} />;
  return <Player key={results.length} title={title} item={items[results.length]!} index={results.length} total={items.length} onDone={done} />;
}

function Player({ title, item, index, total, onDone }: { title: string; item: DrillItem; index: number; total: number; onDone: (r: Result) => void }) {
  const { colors } = useTheme();
  const [choice, setChoice] = useState<number | null>(null);
  const [typed, setTyped] = useState('');
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);

  const response = item.kind === 'choice' ? (choice != null ? item.options[choice]! : '') : typed.trim();
  const raw = item.kind === 'choice' ? scoreChoice(item, choice) : item.kind === 'numeric' ? scoreNumeric(item, parseNumber(typed)) : scoreEstimate(item, parseNumber(typed));
  const correct = raw >= 1;
  const unreadable = item.kind !== 'choice' && typed.trim() !== '' && parseNumber(typed) == null;

  const finish = (outcome: number) => {
    setSaving(true);
    onDone({ item, outcome, response });
  };

  return (
    <Screen back title={title} eyebrow={`${index + 1} of ${total}  ·  ${categoryLabel(item)}`}>
      <Card style={styles.card}>
        <RichText text={item.prompt} />
        {item.graph ? <DrillGraph graph={item.graph} label={`Graph of ${item.graph.yLabel} against ${item.graph.xLabel}`} /> : null}
        {item.kind === 'choice' ? (
          <View style={styles.options}>
            {item.options.map((o, i) => (
              <Chip
                key={o}
                label={o}
                selected={choice === i}
                disabled={checked}
                onPress={() => setChoice(i)}
                leading={
                  checked && i === item.answer ? (
                    <Check size={iconSize.sm} color={colors.positive} strokeWidth={iconStroke} />
                  ) : checked && choice === i ? (
                    <X size={iconSize.sm} color={colors.danger} strokeWidth={iconStroke} />
                  ) : undefined
                }
              />
            ))}
          </View>
        ) : (
          <TextField
            label={`Answer${item.unit ? ` (${item.unit})` : ''}`}
            value={typed}
            onChangeText={setTyped}
            editable={!checked}
            keyboardType="numbers-and-punctuation"
            placeholder="A number or a fraction like 5/36"
            error={unreadable ? 'Write a number, a fraction like 1/4, or 3e8' : undefined}
          />
        )}
        {!checked ? (
          <View style={styles.row}>
            <Button label="Check" variant="primary" disabled={!response || unreadable} onPress={() => setChecked(true)} />
            <Button label="Skip" variant="ghost" disabled={saving} onPress={() => finish(0)} />
          </View>
        ) : (
          <View style={{ gap: space[3] }} accessibilityLiveRegion="polite">
            <Text variant="bodyMedium" tone={correct ? 'accent' : raw > 0 ? 'warning' : 'danger'}>
              {correct ? 'Right' : raw > 0 ? 'Close' : 'Not quite'}
              <Text tone="secondary">{`  ·  expected ${expectedText(item)}`}</Text>
            </Text>
            <RichText text={item.explanation} size="small" />
            <View style={styles.row}>
              <Button label={index + 1 === total ? 'Finish' : 'Next'} variant="primary" loading={saving} onPress={() => finish(raw)} />
            </View>
          </View>
        )}
      </Card>
    </Screen>
  );
}

function Summary({ title, results }: { title: string; results: Result[] }) {
  const router = useRouter();
  const { colors } = useTheme();
  const score = results.reduce((a, r) => a + r.outcome, 0) / results.length;
  const solved = score >= SOLVED_SHARE;
  return (
    <Screen back title={title} eyebrow="Finished">
      <Card style={styles.card}>
        <Text variant="title">{solved ? 'Solved' : 'Finished'}</Text>
        <Text tone="secondary">
          {`${Math.round(score * 100)}% of full credit.`} {solved ? 'Same set for everyone today; a new one tomorrow.' : `${Math.round(SOLVED_SHARE * 100)}% counts as solved. You can play it again today; the best score is kept.`}
        </Text>
        <View style={{ gap: space[2] }}>
          {results.map((r, i) => (
            <View key={`${r.item.id}-${i}`} style={styles.resultRow}>
              {r.outcome >= 1 ? (
                <Check size={iconSize.sm} color={colors.positive} strokeWidth={iconStroke} />
              ) : (
                <X size={iconSize.sm} color={r.outcome > 0 ? colors.warning : colors.danger} strokeWidth={iconStroke} />
              )}
              <Text variant="small" style={{ flex: 1 }} numberOfLines={1}>
                {categoryLabel(r.item)}
              </Text>
              <Text variant="mono" tone="muted" tabular>
                {r.response ? `${r.response} · expected ${expectedText(r.item)}` : `skipped · expected ${expectedText(r.item)}`}
              </Text>
            </View>
          ))}
        </View>
        <View style={styles.row}>
          <Button label="Back to challenges" variant="primary" onPress={() => router.back()} />
        </View>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[4], maxWidth: 760 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  row: { flexDirection: 'row', gap: space[3] },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 28 },
});
