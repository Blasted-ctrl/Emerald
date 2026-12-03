import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check, RotateCcw, X } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RichText } from '@/components/rich';
import { Button, Card, FieldLabel, Screen, SectionHeader, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { drillsRepo } from '@/database/repositories/drills';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { Chip, formatRatio, RatioBar } from '@/features/practice/components';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, space } from '@/theme/tokens';
import type { ID } from '@/types/models';

import { DrillGraph } from './DrillGraph';
import {
  buildSession,
  categoriesFor,
  categoryLabel,
  expectedText,
  parseNumber,
  scoreChoice,
  scoreEstimate,
  scoreNumeric,
  scoreStrategy,
  type Justification,
} from './scoring';
import type { DrillItem, DrillKind } from './types';

const LENGTHS = [5, 10, 15] as const;

type Result = { item: DrillItem; outcome: number; response: string };

export function DrillSessionScreen() {
  const params = useLocalSearchParams<{ drill?: string; category?: string }>();
  const kind: DrillKind = params.drill === 'literacy' ? 'literacy' : 'strategy';
  const category = categoriesFor(kind).some((c) => c.id === params.category) ? params.category! : null;
  const [items, setItems] = useState<DrillItem[] | null>(null);
  const [conceptId, setConceptId] = useState<ID | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const title = category ? categoryLabel(kind, category) : kind === 'strategy' ? 'Choose a method' : 'Maths literacy';

  const start = (length: number, concept: ID | null) => {
    setConceptId(concept);
    setResults([]);
    setItems(buildSession({ kind, categories: category ? [category] : [], length, seed: Date.now() }));
  };

  if (!items) return <Setup kind={kind} title={title} category={category} onStart={start} />;
  if (results.length >= items.length) return <Summary kind={kind} title={title} results={results} onAgain={() => setItems(null)} />;
  return (
    <Player
      key={results.length}
      kind={kind}
      title={title}
      item={items[results.length]!}
      index={results.length}
      total={items.length}
      conceptId={conceptId}
      onDone={(r) => setResults((list) => [...list, r])}
    />
  );
}

// ---- Setup ---------------------------------------------------------------------------

function Setup({ kind, title, category, onStart }: { kind: DrillKind; title: string; category: string | null; onStart: (length: number, concept: ID | null) => void }) {
  const concepts = useQuery(() => knowledgeRepo.listConcepts(db()), ['knowledge']);
  const [length, setLength] = useState<number>(10);
  const [concept, setConcept] = useState<ID | null>(null);
  const topicName = category ? categoriesFor(kind).find((c) => c.id === category)?.topicName : null;
  return (
    <Screen back title={title} subtitle={kind === 'strategy' ? 'Pick the method that fits and say why. Do not solve the problem.' : 'Answer quickly; each item is checked on the device.'}>
      <Card style={{ gap: space[5], maxWidth: 680 }}>
        <View style={{ gap: space[2] }}>
          <FieldLabel label="Length" />
          <View style={styles.chips}>
            {LENGTHS.map((n) => (
              <Chip key={n} label={`${n} items`} selected={length === n} onPress={() => setLength(n)} />
            ))}
          </View>
        </View>
        <View style={{ gap: space[2] }}>
          <FieldLabel label="Count it as evidence for" hint={topicName ? `Automatic matches a concept named like "${topicName}"` : 'Automatic matches a concept by the category name'} />
          <View style={styles.chips}>
            <Chip label="Automatic" selected={concept == null} onPress={() => setConcept(null)} />
            {(concepts.data ?? []).slice(0, 40).map((c) => (
              <Chip key={c.id} label={c.name} selected={concept === c.id} onPress={() => setConcept(c.id)} />
            ))}
          </View>
        </View>
        <View style={{ flexDirection: 'row' }}>
          <Button label="Start" variant="primary" onPress={() => onStart(length, concept)} />
        </View>
      </Card>
    </Screen>
  );
}

// ---- Player --------------------------------------------------------------------------

function Player({
  kind,
  title,
  item,
  index,
  total,
  conceptId,
  onDone,
}: {
  kind: DrillKind;
  title: string;
  item: DrillItem;
  index: number;
  total: number;
  conceptId: ID | null;
  onDone: (r: Result) => void;
}) {
  const { colors } = useTheme();
  const [choice, setChoice] = useState<number | null>(null);
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const startedAt = useRef<number | null>(null);
  const strategy = kind === 'strategy' && item.kind === 'choice';

  const mark = () => {
    if (startedAt.current == null) startedAt.current = Date.now();
  };
  const response = item.kind === 'choice' ? (choice != null ? item.options[choice]! : '') : typed.trim();
  const raw = item.kind === 'choice' ? scoreChoice(item, choice) : item.kind === 'numeric' ? scoreNumeric(item, parseNumber(typed)) : scoreEstimate(item, parseNumber(typed));
  const correct = raw >= 1;
  const unreadable = item.kind !== 'choice' && typed.trim() !== '' && parseNumber(typed) == null;

  const finish = async (justification: Justification | null) => {
    const outcome = strategy ? scoreStrategy(correct, justification ?? 'skipped') : raw;
    setSaving(true);
    try {
      const category = categoriesFor(kind).find((c) => c.id === item.category);
      await mutate(['knowledge', 'practice'], () =>
        drillsRepo.record(db(), {
          drill: kind,
          category: item.category,
          itemId: item.id,
          prompt: item.prompt,
          response,
          expected: expectedText(item),
          outcome,
          justification: strategy ? reason.trim() : undefined,
          justified: strategy && justification && justification !== 'skipped' ? justification !== 'no' : null,
          durationMs: startedAt.current != null ? Date.now() - startedAt.current : null,
          conceptId,
          topicName: category?.topicName ?? null,
        }),
      );
      onDone({ item, outcome, response });
    } catch (e) {
      showError(e, 'The answer could not be saved');
      setSaving(false);
    }
  };

  return (
    <Screen back title={title} eyebrow={`${index + 1} of ${total}  ·  ${categoryLabel(kind, item.category)}`}>
      <Card style={{ gap: space[4], maxWidth: 760 }}>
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
                onPress={() => {
                  mark();
                  setChoice(i);
                }}
                leading={checked && i === item.answer ? <Check size={iconSize.sm} color={colors.positive} strokeWidth={iconStroke} /> : checked && choice === i ? <X size={iconSize.sm} color={colors.danger} strokeWidth={iconStroke} /> : undefined}
              />
            ))}
          </View>
        ) : (
          <TextField
            label={item.kind === 'estimate' ? `Your estimate${item.unit ? ` (${item.unit})` : ''}` : `Answer${item.unit ? ` (${item.unit})` : ''}`}
            value={typed}
            onChangeText={(t) => {
              mark();
              setTyped(t);
            }}
            editable={!checked}
            keyboardType="numbers-and-punctuation"
            placeholder={item.kind === 'estimate' ? 'For example 3e7 or 3 × 10^7' : 'A number'}
            error={unreadable ? 'Write a number, a fraction like 1/4, or 3e8' : undefined}
          />
        )}

        {strategy ? (
          <TextField
            label="Why this method?"
            value={reason}
            onChangeText={(t) => {
              mark();
              setReason(t);
            }}
            editable={!checked}
            multiline
            placeholder="Name the feature of the problem that decides it"
          />
        ) : null}

        {!checked ? (
          <View style={{ flexDirection: 'row', gap: space[3] }}>
            <Button label="Check" variant="primary" disabled={!response || unreadable} onPress={() => setChecked(true)} />
            <Button label="Skip" variant="ghost" onPress={() => finish(null)} disabled={saving} />
          </View>
        ) : (
          <View style={{ gap: space[3] }}>
            <Text variant="bodyMedium" tone={correct ? 'accent' : raw > 0 ? 'warning' : 'danger'}>
              {correct ? 'Right' : raw > 0 ? 'Close' : 'Not quite'}
              <Text tone="secondary">{`  ·  expected ${expectedText(item)}`}</Text>
            </Text>
            <RichText text={item.explanation} size="small" />
            {item.kind === 'choice' && item.cues?.length ? (
              <Text variant="small" tone="secondary">
                Deciding features: {item.cues.join('; ')}
              </Text>
            ) : null}
            {strategy && correct && reason.trim() ? (
              <View style={{ gap: space[2] }}>
                <FieldLabel label="Did your reason name a deciding feature?" />
                <View style={styles.chips}>
                  <Button label="Yes" size="sm" disabled={saving} onPress={() => finish('yes')} />
                  <Button label="Partly" size="sm" disabled={saving} onPress={() => finish('partly')} />
                  <Button label="No" size="sm" disabled={saving} onPress={() => finish('no')} />
                </View>
              </View>
            ) : (
              <View style={{ flexDirection: 'row' }}>
                <Button label={index + 1 === total ? 'Finish' : 'Next'} variant="primary" loading={saving} onPress={() => finish(strategy ? 'skipped' : null)} />
              </View>
            )}
          </View>
        )}
      </Card>
    </Screen>
  );
}

// ---- Summary -------------------------------------------------------------------------

function Summary({ kind, title, results, onAgain }: { kind: DrillKind; title: string; results: Result[]; onAgain: () => void }) {
  const router = useRouter();
  const mean = results.reduce((n, r) => n + r.outcome, 0) / Math.max(1, results.length);
  const byCategory = new Map<string, number[]>();
  for (const r of results) byCategory.set(r.item.category, [...(byCategory.get(r.item.category) ?? []), r.outcome]);
  const missed = results.filter((r) => r.outcome < 0.8);
  return (
    <Screen back title={title} subtitle="Session complete">
      <View style={{ gap: space[5], maxWidth: 760 }}>
        <Card>
          <Text variant="figure" tabular>
            {formatRatio(mean)}
          </Text>
          <Text tone="secondary" style={{ marginTop: space[1] }}>
            {results.length} {results.length === 1 ? 'item' : 'items'}
            {kind === 'strategy' ? '. A right method with a reason that names the deciding feature counts fully.' : '.'}
          </Text>
          <View style={{ marginTop: space[4], gap: space[3] }}>
            {[...byCategory.entries()].map(([cat, list]) => {
              const m = list.reduce((a, b) => a + b, 0) / list.length;
              return (
                <View key={cat} style={{ gap: space[1] }}>
                  <View style={styles.between}>
                    <Text>{categoryLabel(kind, cat)}</Text>
                    <Text variant="mono" tone="muted" tabular>
                      {formatRatio(m)}
                    </Text>
                  </View>
                  <RatioBar ratio={m} />
                </View>
              );
            })}
          </View>
        </Card>
        {missed.length ? (
          <Card>
            <SectionHeader title="To look at again" detail={String(missed.length)} />
            <View style={{ gap: space[4] }}>
              {missed.map((r, i) => (
                <View key={`${r.item.id}-${i}`} style={{ gap: space[1] }}>
                  <RichText text={r.item.prompt} size="small" />
                  <Text variant="small" tone="secondary">
                    {r.response ? `You: ${r.response}  ·  ` : 'Skipped  ·  '}expected {expectedText(r.item)}
                  </Text>
                </View>
              ))}
            </View>
          </Card>
        ) : null}
        <View style={{ flexDirection: 'row', gap: space[3] }}>
          <Button label="Another session" variant="primary" icon={RotateCcw} onPress={onAgain} />
          <Button label="Done" onPress={() => router.back()} />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  between: { flexDirection: 'row', justifyContent: 'space-between', gap: space[3] },
});
