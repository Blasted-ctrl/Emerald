import { Check, Plus, X } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Button, FieldLabel, IconButton, PressableScale, SegmentedControl, Text, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, iconSize, radius, space } from '@/theme/tokens';

import { parseNumeric } from './grading';
import { MAX_OPTIONS, optionLetter, type AnswerKey } from './model';

type Props<K extends AnswerKey['type']> = {
  value: Extract<AnswerKey, { type: K }>;
  onChange: (key: Extract<AnswerKey, { type: K }>) => void;
};

/** Editor for the answer key of one question type. */
export function KeyEditor({ value, onChange }: { value: AnswerKey; onChange: (key: AnswerKey) => void }) {
  switch (value.type) {
    case 'multiple_choice':
      return <ChoiceEditor value={value} onChange={onChange} />;
    case 'true_false':
      return (
        <View style={{ gap: space[2] }}>
          <FieldLabel label="Correct answer" />
          <SegmentedControl
            accessibilityLabel="Correct answer"
            value={value.correct ? 'true' : 'false'}
            onChange={(v) => onChange({ ...value, correct: v === 'true' })}
            options={[
              { value: 'true', label: 'True' },
              { value: 'false', label: 'False' },
            ]}
          />
        </View>
      );
    case 'short_answer':
      return <ShortEditor value={value} onChange={onChange} />;
    case 'math':
      return <MathEditor value={value} onChange={onChange} />;
    case 'code':
      return <CodeEditor value={value} onChange={onChange} />;
    case 'handwritten':
      return (
        <TextField
          label="Model answer"
          required
          helper="What a full-mark answer contains. Used for AI grading and shown after you submit."
          value={value.model}
          onChangeText={(model) => onChange({ ...value, model })}
          multiline
          placeholder="Key steps, the final result and what earns partial credit"
        />
      );
  }
}

function ChoiceEditor({ value, onChange }: Props<'multiple_choice'>) {
  const { colors } = useTheme();
  const toggle = (i: number) =>
    onChange({ ...value, correct: value.correct.includes(i) ? value.correct.filter((c) => c !== i) : [...value.correct, i].sort((a, b) => a - b) });
  const remove = (i: number) =>
    onChange({
      ...value,
      options: value.options.filter((_, j) => j !== i),
      correct: value.correct.filter((c) => c !== i).map((c) => (c > i ? c - 1 : c)),
    });
  return (
    <View style={{ gap: space[2] }}>
      <FieldLabel label="Options" hint={value.correct.length > 1 ? 'Select all that apply' : 'Single answer'} />
      {value.options.map((o, i) => {
        const correct = value.correct.includes(i);
        return (
          <View key={i} style={styles.optionRow}>
            <PressableScale
              accessibilityRole="checkbox"
              accessibilityState={{ checked: correct }}
              accessibilityLabel={`Option ${optionLetter(i)} is correct`}
              onPress={() => toggle(i)}
              hitSlop={4}
              style={[
                styles.correctToggle,
                { borderColor: correct ? colors.positive : colors.hairlineStrong, backgroundColor: correct ? colors.accentSoft : colors.raised },
              ]}
            >
              {correct ? <Check size={iconSize.sm} color={colors.positive} strokeWidth={2.25} /> : (
                <Text variant="label" tone="muted">
                  {optionLetter(i)}
                </Text>
              )}
            </PressableScale>
            <TextInput
              value={o}
              onChangeText={(t) => onChange({ ...value, options: value.options.map((x, j) => (j === i ? t : x)) })}
              placeholder={`Option ${optionLetter(i)}`}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={`Option ${optionLetter(i)} text`}
              multiline
              style={[styles.input, { color: colors.text, backgroundColor: colors.raised, borderColor: colors.hairline }]}
            />
            <IconButton icon={X} label={`Remove option ${optionLetter(i)}`} disabled={value.options.length <= 2} onPress={() => remove(i)} />
          </View>
        );
      })}
      <View style={styles.rowStart}>
        <Button
          label="Add option"
          icon={Plus}
          size="sm"
          disabled={value.options.length >= MAX_OPTIONS}
          onPress={() => onChange({ ...value, options: [...value.options, ''] })}
        />
      </View>
      <Text variant="caption" tone="muted">
        Tap a letter to mark it correct. With several correct options, partial credit is given: each wrong pick cancels a right one.
      </Text>
    </View>
  );
}

/** Optional non-negative number typed as text; reports null when empty. */
function ToleranceField({ value, onChange, helper }: { value: number | null; onChange: (n: number | null) => void; helper: string }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const parsed = text.trim() ? Number(text.replace(',', '.')) : null;
  const invalid = parsed != null && (!Number.isFinite(parsed) || parsed < 0);
  return (
    <TextField
      label="Tolerance"
      value={text}
      onChangeText={(t) => {
        setText(t);
        const n = t.trim() ? Number(t.replace(',', '.')) : null;
        if (n == null) onChange(null);
        else if (Number.isFinite(n) && n >= 0) onChange(n);
      }}
      keyboardType="decimal-pad"
      placeholder="Exact"
      error={invalid ? 'Enter 0 or a positive number' : null}
      helper={helper}
    />
  );
}

function ShortEditor({ value, onChange }: Props<'short_answer'>) {
  return (
    <View style={{ gap: space[3] }}>
      <FieldLabel label="Accepted answers" hint="Case, accents and punctuation are ignored" />
      {value.accepted.map((a, i) => (
        <View key={i} style={styles.optionRow}>
          <TextField
            label={`Accepted answer ${i + 1}`}
            value={a}
            onChangeText={(t) => onChange({ ...value, accepted: value.accepted.map((x, j) => (j === i ? t : x)) })}
            autoCapitalize="none"
            containerStyle={{ flex: 1 }}
          />
          <IconButton
            icon={X}
            label={`Remove accepted answer ${i + 1}`}
            disabled={value.accepted.length <= 1}
            onPress={() => onChange({ ...value, accepted: value.accepted.filter((_, j) => j !== i) })}
            style={{ marginTop: space[6] }}
          />
        </View>
      ))}
      <View style={styles.rowStart}>
        <Button label="Add accepted answer" icon={Plus} size="sm" onPress={() => onChange({ ...value, accepted: [...value.accepted, ''] })} />
      </View>
      <ToleranceField
        value={value.tolerance}
        onChange={(tolerance) => onChange({ ...value, tolerance })}
        helper="For numeric answers: largest accepted difference. Answers that do not match are reviewed by AI or by you."
      />
    </View>
  );
}

function MathEditor({ value, onChange }: Props<'math'>) {
  const parsed = value.value.trim() ? parseNumeric(value.value) : null;
  return (
    <View style={{ gap: space[3] }}>
      <TextField
        label="Expected answer"
        required
        value={value.value}
        onChangeText={(v) => onChange({ ...value, value: v })}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="0.75, 3/4, 2pi, 1.2e-3 or an expression"
        style={{ fontFamily: fontFamily.mono }}
        helper={
          !value.value.trim()
            ? 'A number, fraction, scientific notation or constant such as pi.'
            : parsed != null
              ? `Checked automatically as ${Number(parsed.toPrecision(10))}`
              : 'Not a plain number: answers are graded by AI or by you.'
        }
      />
      <ToleranceField
        value={value.tolerance}
        onChange={(tolerance) => onChange({ ...value, tolerance })}
        helper="Absolute: an answer is correct when it differs from the expected value by at most this much."
      />
    </View>
  );
}

function CodeEditor({ value, onChange }: Props<'code'>) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space[3] }}>
      <TextField
        label="Language"
        value={value.language}
        onChangeText={(language) => onChange({ ...value, language })}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="python"
      />
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Reference solution" required />
        <TextInput
          value={value.reference}
          onChangeText={(reference) => onChange({ ...value, reference })}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          accessibilityLabel="Reference solution"
          placeholder="A correct solution"
          placeholderTextColor={colors.textMuted}
          style={[styles.code, { color: colors.text, backgroundColor: colors.raised, borderColor: colors.hairline }]}
        />
        <Text variant="caption" tone="muted">
          Code answers are graded by AI against this solution, or by you.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  optionRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  correctToggle: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: space[3],
    paddingVertical: space[2] + 2,
    fontFamily: fontFamily.regular,
    fontSize: 15,
  },
  code: {
    minHeight: 140,
    borderRadius: radius.md,
    borderWidth: 1,
    padding: space[3],
    fontFamily: fontFamily.mono,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  rowStart: { flexDirection: 'row' },
});
