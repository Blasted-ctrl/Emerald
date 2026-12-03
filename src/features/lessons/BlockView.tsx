import { useRouter } from 'expo-router';
import { Check, Eye, FlaskConical, Lightbulb, Save, X } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RichText } from '@/components/rich';
import { Button, PressableScale, Text, TextField } from '@/components/ui';
import { catalogueEntry } from '@/features/lab/catalogue';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';

import { expectedAnswer, markCheck, markPrediction, RECALL_OUTCOME, type BlockState, type RecallRating } from './progress';
import type { CheckBlock, LabBlock, LessonBlock, PredictionBlock, RecallBlock, ReflectionBlock, WorkedExampleBlock } from './schema';

/**
 * One lesson block, interactive. Every change goes to `onChange` with the
 * block's new state; answers that are evidence also pass an outcome (0 to 1).
 * The player saves both straight away, so leaving mid-block loses nothing.
 */
export type BlockChange = (next: BlockState, outcome?: number) => void;

export function BlockView({ block, state, onChange }: { block: LessonBlock; state: BlockState; onChange: BlockChange }) {
  switch (block.type) {
    case 'explanation':
      return (
        <View style={styles.gap}>
          {block.title ? <Text variant="title">{block.title}</Text> : null}
          <RichText text={block.body} selectable />
        </View>
      );
    case 'worked_example':
      return <WorkedExample block={block} state={state} onChange={onChange} />;
    case 'prediction':
      return <Prediction block={block} state={state} onChange={onChange} />;
    case 'check':
      return <CheckQuestion block={block} state={state} onChange={onChange} />;
    case 'lab':
      return <LabReference block={block} state={state} onChange={onChange} />;
    case 'recall':
      return <Recall block={block} state={state} onChange={onChange} />;
    case 'reflection':
      return <Reflection block={block} state={state} onChange={onChange} />;
  }
}

function WorkedExample({ block, state, onChange }: { block: WorkedExampleBlock; state: BlockState; onChange: BlockChange }) {
  const { colors } = useTheme();
  const shown = Math.min(block.steps.length, state.revealed ?? 0);
  const all = shown >= block.steps.length;
  return (
    <View style={styles.gap}>
      <Text variant="label" tone="secondary">
        Problem
      </Text>
      <RichText text={block.problem} selectable />
      {block.steps.slice(0, shown).map((s, i) => (
        <View key={i} style={[styles.step, { borderColor: colors.hairline }]}>
          <Text variant="caption" tone="accent" tabular>
            Step {i + 1}
          </Text>
          <RichText text={s} selectable />
        </View>
      ))}
      {all ? (
        block.answer ? (
          <View style={[styles.result, { backgroundColor: colors.accentSoft }]}>
            <Text variant="label">Result</Text>
            <RichText text={block.answer} selectable />
          </View>
        ) : null
      ) : (
        <View style={styles.gap}>
          <Text variant="small" tone="muted">
            {shown === 0 ? 'Try the first step yourself, then reveal it.' : `Try step ${shown + 1} before you reveal it.`}
          </Text>
          <View style={styles.row}>
            <Button label={`Show step ${shown + 1} of ${block.steps.length}`} icon={Eye} variant="primary" onPress={() => onChange({ ...state, revealed: shown + 1 })} />
            {block.steps.length - shown > 1 ? <Button label="Show all" variant="ghost" onPress={() => onChange({ ...state, revealed: block.steps.length })} /> : null}
          </View>
        </View>
      )}
    </View>
  );
}

function OptionList({
  options,
  selected,
  locked,
  correctIndex,
  onSelect,
  label,
}: {
  options: readonly string[];
  selected: number | null | undefined;
  locked: boolean;
  /** Shown once locked; null when there is no right answer to show. */
  correctIndex: number | null;
  onSelect: (i: number) => void;
  label: string;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: space[2] }}>
      {options.map((o, i) => {
        const chosen = selected === i;
        const right = locked && correctIndex === i;
        const wrong = locked && chosen && correctIndex != null && correctIndex !== i;
        return (
          <PressableScale
            key={i}
            accessibilityRole="radio"
            accessibilityState={{ selected: chosen, disabled: locked }}
            accessibilityLabel={`Option ${i + 1}: ${o}${right ? ', correct' : wrong ? ', your answer, incorrect' : ''}`}
            disabled={locked}
            onPress={() => onSelect(i)}
            style={[
              styles.option,
              {
                borderColor: right ? colors.positive : wrong ? colors.danger : chosen ? colors.accent : colors.hairline,
                backgroundColor: chosen ? colors.accentSoft : colors.raised,
              },
            ]}
          >
            <Text variant="label" tone="secondary" tabular style={styles.optionKey}>
              {String.fromCharCode(65 + i)}
            </Text>
            <View style={{ flex: 1 }}>
              <RichText text={o} size="small" />
            </View>
            {right ? <Check size={iconSize.sm} color={colors.positive} strokeWidth={iconStroke} /> : wrong ? <X size={iconSize.sm} color={colors.danger} strokeWidth={iconStroke} /> : null}
          </PressableScale>
        );
      })}
    </View>
  );
}

function Prediction({ block, state, onChange }: { block: PredictionBlock; state: BlockState; onChange: BlockChange }) {
  const { colors } = useTheme();
  const [choice, setChoice] = useState<number | null>(state.choice ?? null);
  const [text, setText] = useState(state.text ?? '');
  const locked = !!state.shown;
  const hasOptions = block.options.length > 0;
  const ready = hasOptions ? choice != null : text.trim().length > 0;
  const marked = locked ? markPrediction(block, state.choice) : null;

  const commit = () => {
    const result = markPrediction(block, choice);
    onChange({ ...state, choice: hasOptions ? choice : null, text: hasOptions ? '' : text.trim(), shown: true }, result == null ? undefined : result ? 1 : 0);
  };

  return (
    <View style={styles.gap}>
      <Text variant="label" tone="secondary">
        Predict first
      </Text>
      <RichText text={block.prompt} selectable />
      {hasOptions ? (
        <OptionList options={block.options} selected={locked ? state.choice : choice} locked={locked} correctIndex={block.correctIndex} onSelect={setChoice} label="Your prediction" />
      ) : locked ? (
        <View style={[styles.quote, { borderColor: colors.hairlineStrong }]}>
          <Text variant="caption" tone="muted">
            You predicted
          </Text>
          <Text variant="body">{state.text}</Text>
        </View>
      ) : (
        <TextField label="Your prediction" value={text} onChangeText={setText} multiline placeholder="What do you expect, and why?" />
      )}
      {locked ? (
        <View style={[styles.result, { backgroundColor: colors.accentSoft }]}>
          <Text variant="label">{marked == null ? 'What happens' : marked ? 'Your prediction was right' : 'Not what happens'}</Text>
          <RichText text={block.reveal} selectable />
          {marked === false ? (
            <Text variant="small" tone="secondary">
              Work out where your reasoning and the explanation part ways; that gap is the useful part.
            </Text>
          ) : null}
        </View>
      ) : (
        <Button label="Lock in my prediction" variant="primary" disabled={!ready} onPress={commit} accessibilityHint="The answer is shown after you commit" />
      )}
    </View>
  );
}

function CheckQuestion({ block, state, onChange }: { block: CheckBlock; state: BlockState; onChange: BlockChange }) {
  const { colors } = useTheme();
  const [choice, setChoice] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [unreadable, setUnreadable] = useState(false);
  const attempts = state.attempts ?? 0;
  const finished = attempts > 0 && (state.correct === true || state.solved === true || state.shown === true);
  const lastWrong = attempts > 0 && !finished;

  const submit = () => {
    const mark = markCheck(block, { choice, text });
    if (!mark.readable) {
      setUnreadable(true);
      return;
    }
    setUnreadable(false);
    const first = attempts === 0;
    onChange(
      {
        ...state,
        attempts: attempts + 1,
        choice: block.format === 'choice' ? choice : null,
        text: block.format === 'choice' ? '' : text.trim(),
        correct: first ? mark.correct : (state.correct ?? null),
        solved: mark.correct || state.solved,
      },
      // Only the first attempt is evidence; later tries are practice.
      first ? (mark.correct ? 1 : 0) : undefined,
    );
    if (!mark.correct) {
      setChoice(null);
      setText('');
    }
  };

  const answered = block.format === 'choice' ? choice != null : text.trim().length > 0;

  return (
    <View style={styles.gap}>
      <Text variant="label" tone="secondary">
        Check
      </Text>
      <RichText text={block.question} selectable />
      {block.format === 'choice' ? (
        <OptionList
          options={block.options}
          selected={finished ? state.choice : choice}
          locked={finished}
          correctIndex={finished ? block.correctIndex : null}
          onSelect={setChoice}
          label="Answer"
        />
      ) : finished ? (
        <View style={[styles.quote, { borderColor: colors.hairlineStrong }]}>
          <Text variant="caption" tone="muted">
            Your answer
          </Text>
          <Text variant="body">{state.text || '—'}</Text>
        </View>
      ) : (
        <TextField
          label={block.format === 'numeric' ? `Answer${block.unit ? ` (${block.unit})` : ''}` : 'Answer'}
          value={text}
          onChangeText={(t) => {
            setText(t);
            setUnreadable(false);
          }}
          keyboardType={block.format === 'numeric' ? 'numbers-and-punctuation' : 'default'}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={block.format === 'numeric' ? 'A number, e.g. 0.25, 3/4 or 2.5e-3' : 'A short answer'}
          error={unreadable ? (block.format === 'numeric' ? 'That is not a number this can read. Try 0.25, 3/4 or 2.5e-3.' : 'Write an answer first.') : null}
          onSubmitEditing={answered ? submit : undefined}
        />
      )}

      {lastWrong ? (
        <View style={[styles.result, { backgroundColor: colors.dangerSoft }]}>
          <Text variant="label" tone="danger">
            Not quite
          </Text>
          {block.hint ? <RichText text={block.hint} /> : <Text variant="small">Look again at the explanation above, then try once more.</Text>}
        </View>
      ) : null}

      {finished ? (
        <View style={[styles.result, { backgroundColor: state.correct ? colors.accentSoft : colors.raised }]}>
          <Text variant="label">
            {state.correct ? 'Correct first time' : state.solved ? 'Right on a later try' : `The answer: ${expectedAnswer(block)}`}
          </Text>
          {block.explanation ? <RichText text={block.explanation} selectable /> : null}
        </View>
      ) : (
        <View style={styles.row}>
          <Button label={lastWrong ? 'Try again' : 'Check my answer'} variant="primary" icon={Check} disabled={!answered} onPress={submit} />
          {lastWrong ? <Button label="Show the answer" variant="ghost" icon={Lightbulb} onPress={() => onChange({ ...state, shown: true })} /> : null}
        </View>
      )}
    </View>
  );
}

function LabReference({ block, state, onChange }: { block: LabBlock; state: BlockState; onChange: BlockChange }) {
  const router = useRouter();
  const { colors } = useTheme();
  const entry = catalogueEntry(block.entryId);
  return (
    <View style={styles.gap}>
      <View style={[styles.lab, { borderColor: colors.hairlineStrong, backgroundColor: colors.raised }]}>
        <FlaskConical size={iconSize.md} color={colors.accent} strokeWidth={iconStroke} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="label">{entry?.title ?? 'Lab simulation'}</Text>
          {entry ? (
            <Text variant="small" tone="secondary">
              {entry.summary}
            </Text>
          ) : (
            <Text variant="small" tone="warning">
              This simulation is not in this version of the Lab.
            </Text>
          )}
        </View>
      </View>
      {block.prompt ? <RichText text={block.prompt} selectable /> : null}
      <View style={styles.row}>
        <Button
          label={state.done ? 'Open the Lab again' : 'Open in the Lab'}
          icon={FlaskConical}
          variant={state.done ? 'secondary' : 'primary'}
          disabled={!entry}
          onPress={() => {
            onChange({ ...state, done: true });
            router.push({ pathname: '/lab/[id]', params: block.savedId ? { id: block.entryId, saved: block.savedId } : { id: block.entryId } });
          }}
        />
      </View>
      {entry ? (
        <Text variant="caption" tone="muted">
          Model assumptions: {entry.assumptions}
        </Text>
      ) : null}
    </View>
  );
}

const RATINGS: { value: RecallRating; label: string }[] = [
  { value: 'missed', label: 'Missed it' },
  { value: 'partly', label: 'Partly' },
  { value: 'got', label: 'Got it' },
];

function Recall({ block, state, onChange }: { block: RecallBlock; state: BlockState; onChange: BlockChange }) {
  const { colors } = useTheme();
  const [text, setText] = useState(state.text ?? '');
  return (
    <View style={styles.gap}>
      <Text variant="label" tone="secondary">
        From memory
      </Text>
      <RichText text={block.prompt} selectable />
      {state.shown ? (
        <>
          {state.text ? (
            <View style={[styles.quote, { borderColor: colors.hairlineStrong }]}>
              <Text variant="caption" tone="muted">
                You wrote
              </Text>
              <Text variant="body">{state.text}</Text>
            </View>
          ) : null}
          <View style={[styles.result, { backgroundColor: colors.accentSoft }]}>
            <Text variant="label">Answer</Text>
            <RichText text={block.answer} selectable />
          </View>
          <Text variant="small" tone="secondary">
            How did your recall compare?
          </Text>
          <View style={styles.row}>
            {RATINGS.map((r) => (
              <Button
                key={r.value}
                label={r.label}
                variant={state.rating === r.value ? 'primary' : 'secondary'}
                disabled={!!state.rating}
                onPress={() => onChange({ ...state, rating: r.value }, RECALL_OUTCOME[r.value])}
              />
            ))}
          </View>
        </>
      ) : (
        <>
          <TextField label="Your answer (optional)" value={text} onChangeText={setText} multiline placeholder="Write it, or say it out loud, before you reveal" />
          <Button label="Reveal" icon={Eye} variant="primary" onPress={() => onChange({ ...state, text: text.trim(), shown: true })} />
        </>
      )}
    </View>
  );
}

function Reflection({ block, state, onChange }: { block: ReflectionBlock; state: BlockState; onChange: BlockChange }) {
  const [text, setText] = useState(state.text ?? '');
  const saved = (state.text ?? '') === text.trim();
  return (
    <View style={styles.gap}>
      <Text variant="label" tone="secondary">
        Reflect
      </Text>
      <RichText text={block.prompt} selectable />
      <TextField
        label="Your reflection"
        value={text}
        onChangeText={setText}
        onBlur={() => {
          if (!saved) onChange({ ...state, text: text.trim() });
        }}
        multiline
        placeholder="A few honest lines are enough"
      />
      <View style={styles.row}>
        <Button
          label={state.done && saved ? 'Saved' : 'Save reflection'}
          icon={state.done && saved ? Check : Save}
          variant="secondary"
          disabled={state.done && saved}
          onPress={() => onChange({ ...state, text: text.trim(), done: true })}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: space[3] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], alignItems: 'center' },
  step: { gap: space[1], borderLeftWidth: 2, paddingLeft: space[3] },
  result: { gap: space[2], padding: space[4], borderRadius: radius.md },
  quote: { gap: 2, borderLeftWidth: 2, paddingLeft: space[3] },
  option: { flexDirection: 'row', alignItems: 'center', gap: space[3], borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space[3], paddingVertical: space[2], minHeight: 48 },
  optionKey: { width: 18 },
  lab: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start', padding: space[4], borderRadius: radius.md, borderWidth: 1 },
});
