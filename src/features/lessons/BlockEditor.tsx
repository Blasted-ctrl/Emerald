import { ArrowDown, ArrowUp, CircleCheck, Circle, Plus, Trash2, X } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, FieldLabel, IconButton, PressableScale, SegmentedControl, Text, TextField } from '@/components/ui';
import { parseNumber } from '@/features/drills/scoring';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { CATALOGUE } from '@/features/lab/catalogue';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, space } from '@/theme/tokens';

import { BLOCK_LABELS, LIMITS, type CheckBlock, type CheckFormat, type LessonBlock } from './schema';

/** Edits one block in place. The draft may be incomplete; the whole lesson is validated on save. */
export function BlockEditor({
  block,
  index,
  count,
  onChange,
  onMove,
  onRemove,
}: {
  block: LessonBlock;
  index: number;
  count: number;
  onChange: (b: LessonBlock) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <Card style={{ gap: space[3] }}>
      <View style={styles.header}>
        <Text variant="label" tone="accent" tabular>
          {index + 1}
        </Text>
        <Text variant="label" style={{ flex: 1 }}>
          {BLOCK_LABELS[block.type]}
        </Text>
        <IconButton icon={ArrowUp} label={`Move block ${index + 1} up`} size={36} disabled={index === 0} onPress={() => onMove(-1)} />
        <IconButton icon={ArrowDown} label={`Move block ${index + 1} down`} size={36} disabled={index === count - 1} onPress={() => onMove(1)} />
        <IconButton icon={Trash2} label={`Delete block ${index + 1}`} tone="danger" size={36} onPress={onRemove} />
      </View>
      <Fields block={block} onChange={onChange} />
    </Card>
  );
}

const MATH_HINT = 'Markdown; maths between $ signs, e.g. $\\omega_0 = 1/\\sqrt{LC}$';

function Fields({ block, onChange }: { block: LessonBlock; onChange: (b: LessonBlock) => void }) {
  switch (block.type) {
    case 'explanation':
      return (
        <>
          <TextField label="Heading" value={block.title} onChangeText={(title) => onChange({ ...block, title })} placeholder="Optional" maxLength={LIMITS.short} />
          <TextField label="Explanation" required value={block.body} onChangeText={(body) => onChange({ ...block, body })} multiline helper={MATH_HINT} />
        </>
      );
    case 'worked_example':
      return (
        <>
          <TextField label="Problem" required value={block.problem} onChangeText={(problem) => onChange({ ...block, problem })} multiline helper={MATH_HINT} />
          <ListField
            label="Steps"
            hint="Shown one at a time; the student tries each before revealing it"
            items={block.steps}
            max={LIMITS.steps}
            min={1}
            addLabel="Add step"
            multiline
            onChange={(steps) => onChange({ ...block, steps })}
          />
          <TextField label="Result" value={block.answer} onChangeText={(answer) => onChange({ ...block, answer })} placeholder="Optional final answer" />
        </>
      );
    case 'prediction':
      return (
        <>
          <TextField label="Ask for a prediction" required value={block.prompt} onChangeText={(prompt) => onChange({ ...block, prompt })} multiline helper="Asked before anything is explained or simulated" />
          <OptionsField
            label="Options"
            hint="Optional. With options and a right one marked, the prediction is scored"
            options={block.options}
            correctIndex={block.correctIndex}
            allowNoCorrect
            onChange={(options, correctIndex) => onChange({ ...block, options, correctIndex })}
          />
          <TextField label="What actually happens" required value={block.reveal} onChangeText={(reveal) => onChange({ ...block, reveal })} multiline helper="Revealed after the student commits" />
        </>
      );
    case 'check':
      return <CheckFields block={block} onChange={onChange} />;
    case 'lab':
      return (
        <>
          <View style={{ gap: space[2] }}>
            <FieldLabel label="Lab simulation" required />
            <FilterChips accessibilityLabel="Lab simulation" value={block.entryId} onChange={(entryId) => onChange({ ...block, entryId, savedId: entryId === block.entryId ? block.savedId : null })} options={CATALOGUE.map((e) => ({ value: e.id, label: e.title }))} />
          </View>
          <TextField label="What to explore" value={block.prompt} onChangeText={(prompt) => onChange({ ...block, prompt })} multiline placeholder="e.g. Raise the damping until the overshoot disappears. What value does that take?" />
        </>
      );
    case 'recall':
      return (
        <>
          <TextField label="Recall prompt" required value={block.prompt} onChangeText={(prompt) => onChange({ ...block, prompt })} multiline placeholder="e.g. Write the definition of the Laplace transform" />
          <TextField label="Answer" required value={block.answer} onChangeText={(answer) => onChange({ ...block, answer })} multiline helper="Shown after the student tries; they rate their own recall" />
        </>
      );
    case 'reflection':
      return <TextField label="Reflection prompt" required value={block.prompt} onChangeText={(prompt) => onChange({ ...block, prompt })} multiline />;
  }
}

const FORMATS: { value: CheckFormat; label: string }[] = [
  { value: 'choice', label: 'Choice' },
  { value: 'numeric', label: 'Number' },
  { value: 'text', label: 'Short text' },
];

function CheckFields({ block, onChange }: { block: CheckBlock; onChange: (b: LessonBlock) => void }) {
  const setFormat = (format: CheckFormat) =>
    onChange({
      ...block,
      format,
      options: format === 'choice' && block.options.length < 2 ? ['', ''] : block.options,
      correctIndex: format === 'choice' ? (block.correctIndex ?? 0) : block.correctIndex,
      accepted: format === 'text' && !block.accepted.length ? [''] : block.accepted,
      tolerance: block.tolerance ?? 0,
    });
  return (
    <>
      <TextField label="Question" required value={block.question} onChangeText={(question) => onChange({ ...block, question })} multiline helper={MATH_HINT} />
      <SegmentedControl accessibilityLabel="Answer format" value={block.format} onChange={setFormat} options={FORMATS} />
      {block.format === 'choice' ? (
        <OptionsField label="Options" hint="Mark the right one" options={block.options} correctIndex={block.correctIndex} min={2} onChange={(options, correctIndex) => onChange({ ...block, options, correctIndex })} />
      ) : block.format === 'numeric' ? (
        <View style={styles.row}>
          <NumberField label="Answer" required value={block.answer} onChange={(answer) => onChange({ ...block, answer })} />
          <NumberField label="Tolerance (±)" value={block.tolerance} onChange={(tolerance) => onChange({ ...block, tolerance })} />
          <TextField label="Unit" value={block.unit} onChangeText={(unit) => onChange({ ...block, unit })} placeholder="e.g. rad/s" maxLength={40} containerStyle={{ flex: 1, minWidth: 120 }} />
        </View>
      ) : (
        <ListField label="Accepted answers" hint="Case and spacing are ignored" items={block.accepted} max={LIMITS.accepted} min={1} addLabel="Add answer" onChange={(accepted) => onChange({ ...block, accepted })} />
      )}
      <TextField label="Explanation" value={block.explanation} onChangeText={(explanation) => onChange({ ...block, explanation })} multiline placeholder="Why the right answer is right; shown after answering" />
      <TextField label="Hint after a wrong answer" value={block.hint} onChangeText={(hint) => onChange({ ...block, hint })} multiline placeholder="The likely misconception, without giving the answer away" />
    </>
  );
}

function NumberField({ label, value, onChange, required }: { label: string; value: number | null; onChange: (v: number | null) => void; required?: boolean }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const parsed = parseNumber(text);
  return (
    <TextField
      label={label}
      required={required}
      value={text}
      keyboardType="numbers-and-punctuation"
      onChangeText={(t) => {
        setText(t);
        onChange(parseNumber(t));
      }}
      error={text.trim() && parsed == null ? 'Not a number' : null}
      containerStyle={{ flex: 1, minWidth: 120 }}
    />
  );
}

function ListField({
  label,
  hint,
  items,
  max,
  min = 0,
  addLabel,
  multiline,
  onChange,
}: {
  label: string;
  hint?: string;
  items: string[];
  max: number;
  min?: number;
  addLabel: string;
  multiline?: boolean;
  onChange: (items: string[]) => void;
}) {
  return (
    <View style={{ gap: space[2] }}>
      <FieldLabel label={label} hint={hint} />
      {items.map((item, i) => (
        <View key={i} style={styles.listRow}>
          <TextField
            label={`${label} ${i + 1}`}
            value={item}
            multiline={multiline}
            onChangeText={(t) => onChange(items.map((x, j) => (j === i ? t : x)))}
            containerStyle={{ flex: 1 }}
          />
          <IconButton icon={X} label={`Remove ${label.toLowerCase()} ${i + 1}`} size={36} disabled={items.length <= min} onPress={() => onChange(items.filter((_, j) => j !== i))} />
        </View>
      ))}
      {items.length < max ? <Button label={addLabel} icon={Plus} variant="ghost" size="sm" onPress={() => onChange([...items, ''])} /> : null}
    </View>
  );
}

function OptionsField({
  label,
  hint,
  options,
  correctIndex,
  min = 0,
  allowNoCorrect,
  onChange,
}: {
  label: string;
  hint?: string;
  options: string[];
  correctIndex: number | null;
  min?: number;
  allowNoCorrect?: boolean;
  onChange: (options: string[], correctIndex: number | null) => void;
}) {
  const { colors } = useTheme();
  const remove = (i: number) => {
    const next = options.filter((_, j) => j !== i);
    const ci = correctIndex == null ? null : correctIndex === i ? (allowNoCorrect || !next.length ? null : 0) : correctIndex > i ? correctIndex - 1 : correctIndex;
    onChange(next, next.length ? ci : null);
  };
  return (
    <View style={{ gap: space[2] }}>
      <FieldLabel label={label} hint={hint} />
      {options.map((o, i) => {
        const right = correctIndex === i;
        return (
          <View key={i} style={styles.listRow}>
            <PressableScale
              accessibilityRole="radio"
              accessibilityState={{ selected: right }}
              accessibilityLabel={`Mark option ${i + 1} as the right one`}
              hitSlop={6}
              onPress={() => onChange(options, right && allowNoCorrect ? null : i)}
              style={styles.radio}
            >
              {right ? <CircleCheck size={iconSize.lg} color={colors.positive} strokeWidth={iconStroke} /> : <Circle size={iconSize.lg} color={colors.textMuted} strokeWidth={iconStroke} />}
            </PressableScale>
            <TextField label={`Option ${i + 1}`} value={o} onChangeText={(t) => onChange(options.map((x, j) => (j === i ? t : x)), correctIndex)} containerStyle={{ flex: 1 }} />
            <IconButton icon={X} label={`Remove option ${i + 1}`} size={36} disabled={options.length <= min} onPress={() => remove(i)} />
          </View>
        );
      })}
      {options.length < LIMITS.options ? (
        <Button
          label="Add option"
          icon={Plus}
          variant="ghost"
          size="sm"
          onPress={() => {
            // A prediction goes from no options straight to two, the least that makes a choice.
            const next = options.length === 0 ? ['', ''] : [...options, ''];
            onChange(next, correctIndex ?? (allowNoCorrect ? null : 0));
          }}
        />
      ) : null}
      {allowNoCorrect && options.length ? (
        <Button label="Remove all options" variant="ghost" size="sm" onPress={() => onChange([], null)} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  listRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space[2] },
  radio: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
});
