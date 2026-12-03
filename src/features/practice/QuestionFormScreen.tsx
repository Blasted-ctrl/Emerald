import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RichText } from '@/components/rich';
import { Button, FieldLabel, FormSheet, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { practiceRepo } from '@/database/repositories/practice';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { ASSESSMENT_HINTS, ASSESSMENT_LABELS, ASSESSMENT_TYPES, type AssessmentType } from './assessment';
import { Chip, Stepper } from './components';
import { KeyEditor } from './KeyEditor';
import {
  cleanQuestion,
  emptyKey,
  formatPoints,
  optionLetter,
  QUESTION_TYPE_LABELS,
  QUESTION_TYPES,
  validateQuestion,
  type AnswerKey,
  type Question,
  type QuestionType,
} from './model';

async function loadForm(examId: string, id: string | undefined) {
  const exam = await practiceRepo.get(db(), examId);
  if (!exam) return null;
  const [questions, courseTopics] = await Promise.all([
    practiceRepo.listQuestions(db(), examId),
    exam.courseId ? coursesRepo.listTopics(db(), exam.courseId) : Promise.resolve([]),
  ]);
  const topics = [...new Set([...questions.map((q) => q.topic ?? ''), ...courseTopics.map((t) => t.name)].map((t) => t.trim()).filter(Boolean))];
  return { exam, question: id ? (questions.find((q) => q.id === id) ?? null) : null, topics };
}

export function QuestionFormScreen() {
  const { examId, id } = useLocalSearchParams<{ examId: string; id?: string }>();
  const { data, loading } = useQuery(() => loadForm(examId, id), [], [examId, id]);
  const [round, setRound] = useState(0);
  const [lastType, setLastType] = useState<QuestionType>('multiple_choice');
  if (loading) return null;
  if (!data || (id && !data.question)) {
    return (
      <FormSheet title="Question not found" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">This question or its exam no longer exists.</Text>
      </FormSheet>
    );
  }
  return (
    <QuestionForm
      key={`${id ?? 'new'}-${round}`}
      examId={examId}
      initial={data.question}
      topics={data.topics}
      defaultType={lastType}
      onSavedAnother={(type) => {
        setLastType(type);
        setRound((r) => r + 1);
      }}
    />
  );
}

function QuestionForm({
  examId,
  initial,
  topics,
  defaultType,
  onSavedAnother,
}: {
  examId: string;
  initial: Question | null;
  topics: string[];
  defaultType: QuestionType;
  onSavedAnother: (type: QuestionType) => void;
}) {
  const { colors } = useTheme();
  const [type, setType] = useState<QuestionType>(initial?.key.type ?? defaultType);
  const [keys, setKeys] = useState<Record<QuestionType, AnswerKey>>(() => {
    const all = Object.fromEntries(QUESTION_TYPES.map((t) => [t, emptyKey(t)])) as Record<QuestionType, AnswerKey>;
    if (initial) all[initial.key.type] = initial.key;
    return all;
  });
  const [prompt, setPrompt] = useState(initial?.prompt ?? '');
  const [explanation, setExplanation] = useState(initial?.explanation ?? '');
  const [points, setPoints] = useState(initial?.points ?? (defaultType === 'multiple_choice' || defaultType === 'true_false' ? 1 : 2));
  const [topic, setTopic] = useState(initial?.topic ?? '');
  const [assessment, setAssessment] = useState<AssessmentType | null>(initial?.assessment ?? null);
  const [dirty, setDirty] = useState(false);
  const [savingAnother, setSavingAnother] = useState(false);
  const touch =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setDirty(true);
    };

  const key = keys[type];
  const input = cleanQuestion({ prompt, explanation, points, topic: topic || null, key, assessment });
  const problem = validateQuestion(input);

  const persist = async () => {
    if (problem) throw new Error(problem);
    if (initial) await mutate(['practice'], () => practiceRepo.updateQuestion(db(), initial.id, input));
    else await mutate(['practice'], () => practiceRepo.addQuestion(db(), examId, input));
  };

  const saveAnother = async () => {
    if (savingAnother) return;
    setSavingAnother(true);
    try {
      await persist();
      showToast({ message: 'Question added' });
      onSavedAnother(type);
    } catch (e) {
      showError(e);
      setSavingAnother(false);
    }
  };

  return (
    <FormSheet
      title={initial ? `Edit question ${initial.position + 1}` : 'New question'}
      saveLabel={initial ? 'Save' : 'Add'}
      onSave={persist}
      canSave={!problem}
      dirty={dirty}
      footerStart={!initial ? <Button label="Add another" variant="ghost" loading={savingAnother} disabled={!!problem} onPress={saveAnother} /> : null}
      onDelete={
        initial
          ? async () => {
              const answers = await practiceRepo.answerCount(db(), initial.id);
              const ok = await confirm({
                title: 'Delete this question?',
                message: answers
                  ? 'Answers to it in earlier attempts are deleted with it; their scores are kept as they were.'
                  : 'It will be removed from the exam.',
                details: answers ? [`${answers} answer${answers === 1 ? '' : 's'} in past attempts`] : undefined,
                confirmLabel: 'Delete question',
                destructive: true,
              });
              if (!ok) return false;
              await mutate(['practice'], () => practiceRepo.removeQuestion(db(), initial.id));
              return true;
            }
          : undefined
      }
    >
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Type" />
        <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Question type">
          {QUESTION_TYPES.map((t) => (
            <Chip key={t} label={QUESTION_TYPE_LABELS[t]} selected={type === t} onPress={() => touch(setType)(t)} />
          ))}
        </View>
      </View>
      <View style={{ gap: space[2] }}>
        <FieldLabel label="What it tests" hint={assessment ? ASSESSMENT_HINTS[assessment] : 'Optional. Explaining, deriving or choosing a method count as different evidence.'} />
        <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Assessment type">
          {ASSESSMENT_TYPES.map((a) => (
            <Chip key={a} label={ASSESSMENT_LABELS[a]} selected={assessment === a} onPress={() => touch(setAssessment)(assessment === a ? null : a)} />
          ))}
        </View>
      </View>
      <TextField
        label="Question"
        required
        value={prompt}
        onChangeText={touch(setPrompt)}
        multiline
        placeholder="Markdown and LaTeX: $\int_0^1 x^2\,dx$"
        helper="Use $...$ for inline maths and $$...$$ for display maths."
        autoFocus={!initial}
      />
      <KeyEditor value={key} onChange={(k) => touch(setKeys)({ ...keys, [k.type]: k })} />
      <View style={styles.pointsRow}>
        <Stepper label="Points" value={points} onChange={touch(setPoints)} min={0.5} max={100} step={0.5} format={formatPoints} />
      </View>
      <View style={{ gap: space[2] }}>
        <TextField
          label="Topic"
          value={topic}
          onChangeText={touch(setTopic)}
          placeholder="Laplace transforms"
          helper="Used to track your weak topics."
        />
        {topics.length ? (
          <View style={styles.wrap}>
            {topics.slice(0, 12).map((t) => (
              <Chip key={t} label={t} role="button" selected={topic.trim().toLowerCase() === t.toLowerCase()} onPress={() => touch(setTopic)(t)} />
            ))}
          </View>
        ) : null}
      </View>
      <TextField
        label="Explanation"
        value={explanation}
        onChangeText={touch(setExplanation)}
        multiline
        placeholder="Why the answer is right. Shown after checking or submitting."
      />
      {prompt.trim() ? (
        <View style={{ gap: space[2] }}>
          <FieldLabel label="Preview" />
          <View style={[styles.preview, { borderColor: colors.hairline, backgroundColor: colors.background }]}>
            <RichText text={prompt} />
            {key.type === 'multiple_choice'
              ? key.options.map((o, i) =>
                  o.trim() ? (
                    <View key={i} style={styles.previewOption}>
                      <Text variant="label" tone={key.correct.includes(i) ? 'accent' : 'muted'} style={{ width: 20 }}>
                        {optionLetter(i)}
                      </Text>
                      <View style={{ flex: 1 }}>
                        <RichText text={o} size="small" />
                      </View>
                    </View>
                  ) : null,
                )
              : null}
            {explanation.trim() ? (
              <View style={{ gap: space[1] }}>
                <Text variant="label" tone="muted">
                  Explanation
                </Text>
                <RichText text={explanation} size="small" />
              </View>
            ) : null}
          </View>
        </View>
      ) : null}
      {problem && dirty ? (
        <Text variant="caption" tone="warning" accessibilityLiveRegion="polite">
          {problem}
        </Text>
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  pointsRow: { flexDirection: 'row', gap: space[4] },
  preview: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[4], gap: space[3] },
  previewOption: { flexDirection: 'row', gap: space[2], alignItems: 'flex-start' },
});
