import { Check } from 'lucide-react-native';
import { StyleSheet, TextInput, View } from 'react-native';

import { RichText } from '@/components/rich';
import { FieldLabel, PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, iconSize, radius, space } from '@/theme/tokens';

import { HandwritingPad } from './HandwritingPad';
import { encodeChoice, isMultiSelect, optionLetter, parseChoice, parseHandwriting, type Question } from './model';

type Props = {
  question: Question;
  response: string | null;
  onChange: (response: string | null, immediate: boolean) => void;
  disabled?: boolean;
  onDrawingChange?: (drawing: boolean) => void;
  /** Practice mode after checking: marks the correct options. */
  reveal?: boolean;
};

/** The answer control for one question, by type. */
export function AnswerInput({ question, response, onChange, disabled, onDrawingChange, reveal }: Props) {
  const key = question.key;
  switch (key.type) {
    case 'multiple_choice':
      return <ChoiceInput question={question} response={response} onChange={onChange} disabled={disabled} reveal={reveal} />;
    case 'true_false':
      return <TrueFalseInput response={response} onChange={onChange} disabled={disabled} correct={reveal ? key.correct : null} />;
    case 'short_answer':
      return <TextAnswer label="Your answer" value={response} onChange={onChange} disabled={disabled} placeholder="Type your answer" />;
    case 'math':
      return <MathAnswer value={response} onChange={onChange} disabled={disabled} />;
    case 'code':
      return <TextAnswer label={`Your code${key.language ? ` (${key.language})` : ''}`} value={response} onChange={onChange} disabled={disabled} mono multiline placeholder="Write your solution" />;
    case 'handwritten':
      return (
        <HandwritingPad
          key={question.id}
          initial={parseHandwriting(response)}
          onChange={(r) => onChange(r, false)}
          readOnly={disabled}
          onDrawingChange={onDrawingChange}
          accessibilityLabel={`Handwriting area for question ${question.position + 1}`}
        />
      );
  }
}

function ChoiceInput({ question, response, onChange, disabled, reveal }: Omit<Props, 'onDrawingChange'>) {
  const { colors } = useTheme();
  const key = question.key;
  if (key.type !== 'multiple_choice') return null;
  const multi = isMultiSelect(key);
  const selected = parseChoice(response);
  const pick = (i: number) => {
    if (multi) onChange(encodeChoice(selected.includes(i) ? selected.filter((s) => s !== i) : [...selected, i]), true);
    else onChange(encodeChoice(selected.includes(i) ? [] : [i]), true);
  };
  return (
    <View style={{ gap: space[2] }} accessibilityRole={multi ? undefined : 'radiogroup'}>
      <Text variant="caption" tone="muted">
        {multi ? 'Select all that apply' : 'Select one'}
      </Text>
      {key.options.map((o, i) => {
        const on = selected.includes(i);
        const isCorrect = reveal && key.correct.includes(i);
        const isWrong = reveal && on && !key.correct.includes(i);
        const border = isCorrect ? colors.positive : isWrong ? colors.danger : on ? colors.accent : colors.hairline;
        return (
          <PressableScale
            key={i}
            static
            accessibilityRole={multi ? 'checkbox' : 'radio'}
            accessibilityState={multi ? { checked: on, disabled } : { selected: on, disabled }}
            accessibilityLabel={`${optionLetter(i)}. ${o}${isCorrect ? ', correct answer' : isWrong ? ', incorrect' : ''}`}
            disabled={disabled}
            onPress={() => pick(i)}
            style={({ pressed }) => [
              styles.option,
              { borderColor: border, backgroundColor: on ? colors.accentSoft : pressed ? colors.raised : colors.surface },
            ]}
          >
            <View
              style={[
                multi ? styles.box : styles.radio,
                { borderColor: on ? colors.accent : colors.hairlineStrong, backgroundColor: on && multi ? colors.accent : 'transparent' },
              ]}
            >
              {on && multi ? <Check size={iconSize.sm - 2} color={colors.onPrimary} strokeWidth={2.5} /> : null}
              {on && !multi ? <View style={[styles.radioDot, { backgroundColor: colors.accent }]} /> : null}
            </View>
            <Text variant="label" tone="muted" style={styles.letter}>
              {optionLetter(i)}
            </Text>
            <View style={{ flex: 1 }}>
              <RichText text={o} />
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}

function TrueFalseInput({
  response,
  onChange,
  disabled,
  correct,
}: {
  response: string | null;
  onChange: Props['onChange'];
  disabled?: boolean;
  correct: boolean | null;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.tfRow} accessibilityRole="radiogroup" accessibilityLabel="True or false">
      {(['true', 'false'] as const).map((v) => {
        const on = response === v;
        const right = correct != null && (v === 'true') === correct;
        const border = right ? colors.positive : correct != null && on ? colors.danger : on ? colors.accent : colors.hairline;
        return (
          <PressableScale
            key={v}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled }}
            accessibilityLabel={v === 'true' ? 'True' : 'False'}
            disabled={disabled}
            onPress={() => onChange(on ? null : v, true)}
            style={[styles.tf, { borderColor: border, backgroundColor: on ? colors.accentSoft : colors.surface }]}
          >
            <Text variant="bodyMedium" tone={on ? 'primary' : 'secondary'}>
              {v === 'true' ? 'True' : 'False'}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

function TextAnswer({
  label,
  value,
  onChange,
  disabled,
  mono,
  multiline,
  placeholder,
}: {
  label: string;
  value: string | null;
  onChange: Props['onChange'];
  disabled?: boolean;
  mono?: boolean;
  multiline?: boolean;
  placeholder: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space[2] }}>
      <FieldLabel label={label} />
      <TextInput
        value={value ?? ''}
        onChangeText={(t) => onChange(t, false)}
        editable={!disabled}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={label}
        autoCorrect={!mono}
        autoCapitalize={mono ? 'none' : 'sentences'}
        spellCheck={!mono}
        selectionColor={colors.primary}
        style={[
          styles.input,
          mono && styles.mono,
          multiline && styles.multiline,
          { color: colors.text, backgroundColor: colors.raised, borderColor: colors.hairline, opacity: disabled ? 0.7 : 1 },
        ]}
      />
    </View>
  );
}

function MathAnswer({ value, onChange, disabled }: { value: string | null; onChange: Props['onChange']; disabled?: boolean }) {
  const { colors } = useTheme();
  const text = value ?? '';
  const preview = text.trim() ? (text.includes('$') ? text : `$${text}$`) : '';
  return (
    <View style={{ gap: space[2] }}>
      <TextAnswer label="Your answer" value={value} onChange={onChange} disabled={disabled} mono placeholder="0.75, 3/4, 2pi or \frac{3}{4}" />
      {preview ? (
        <View style={[styles.preview, { borderColor: colors.hairline }]} accessibilityLabel="Preview of your answer">
          <Text variant="caption" tone="muted">
            Preview
          </Text>
          <RichText text={preview} />
        </View>
      ) : (
        <Text variant="caption" tone="muted">
          Numbers, fractions, scientific notation (1.2e-3) and pi are checked automatically. Write LaTeX for expressions.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 52,
    paddingHorizontal: space[4],
    paddingVertical: space[3],
    borderRadius: radius.md,
    borderWidth: 1,
  },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  box: { width: 22, height: 22, borderRadius: radius.xs, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  letter: { width: 16 },
  tfRow: { flexDirection: 'row', gap: space[3] },
  tf: { flex: 1, minHeight: 56, borderRadius: radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  input: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: space[3],
    paddingVertical: space[3],
    fontFamily: fontFamily.regular,
    fontSize: 16,
  },
  mono: { fontFamily: fontFamily.mono, fontSize: 14 },
  multiline: { minHeight: 200, textAlignVertical: 'top' },
  preview: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[3], gap: space[2] },
});
