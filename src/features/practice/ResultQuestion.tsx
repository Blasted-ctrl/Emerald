import { useRouter } from 'expo-router';
import { Check, NotebookPen, SlidersHorizontal, X } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { RichText } from '@/components/rich';
import { Button, Card, FieldLabel, SegmentedControl, Text } from '@/components/ui';
import { db } from '@/database/client';
import { practiceRepo, type AttemptAnswer } from '@/database/repositories/practice';
import { mutate } from '@/stores/dataStore';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, iconSize, radius, space } from '@/theme/tokens';

import { Badge, GraderBadge, Stepper, type BadgeTone } from './components';
import { HandwritingPad } from './HandwritingPad';
import { describeKey, formatPoints, hasResponse, optionLetter, parseChoice, parseHandwriting, QUESTION_TYPE_LABELS, type Question } from './model';

export function answerStatus(q: Question, a: AttemptAnswer | undefined): { label: string; tone: BadgeTone } {
  if (!a || !hasResponse(q.key, a.response)) return { label: 'Unanswered', tone: 'danger' };
  if (a.points == null) return { label: 'Needs review', tone: 'warning' };
  if (a.isCorrect) return { label: 'Correct', tone: 'positive' };
  if (a.points > 0) return { label: 'Partly correct', tone: 'warning' };
  return { label: 'Incorrect', tone: 'danger' };
}

export function ResultQuestion({ attemptId, question: q, index, answer: a }: { attemptId: string; question: Question; index: number; answer: AttemptAnswer | undefined }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const status = answerStatus(q, a);
  const answered = !!a && hasResponse(q.key, a.response);
  return (
    <Card style={{ gap: space[4] }}>
      <View style={styles.head}>
        <Text variant="label" tone="muted" tabular style={{ flex: 1 }}>
          Question {index + 1} · {QUESTION_TYPE_LABELS[q.key.type]}
          {q.topic ? ` · ${q.topic}` : ''}
        </Text>
        <Text variant="bodyMedium" tabular>
          {a?.points != null ? formatPoints(a.points) : '–'}/{formatPoints(q.points)}
        </Text>
      </View>
      <View style={styles.badges}>
        <Badge label={status.label} tone={status.tone} />
        {answered ? <GraderBadge grader={a?.grader ?? null} /> : null}
      </View>
      <RichText text={q.prompt} selectable />
      <Section title="Your answer">
        <AnswerView question={q} response={a?.response ?? null} />
      </Section>
      {q.key.type !== 'multiple_choice' ? (
        <Section title={q.key.type === 'handwritten' ? 'Model answer' : 'Correct answer'}>
          {q.key.type === 'code' ? <CodeBlock text={q.key.reference} /> : <RichText text={describeKey(q.key)} selectable />}
        </Section>
      ) : null}
      {a?.feedback && (a.grader === 'ai' || a.grader === 'manual' || a.points == null) ? (
        <Section title={a.grader === 'ai' ? 'AI feedback' : 'Feedback'}>
          <RichText text={a.feedback} size="small" selectable />
        </Section>
      ) : null}
      {q.explanation ? (
        <Section title="Explanation">
          <RichText text={q.explanation} size="small" selectable />
        </Section>
      ) : null}
      {editing ? (
        <OverrideEditor attemptId={attemptId} question={q} answer={a} onDone={() => setEditing(false)} />
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          <Button
            label={a?.points == null && answered ? 'Grade manually' : 'Adjust grade'}
            icon={SlidersHorizontal}
            size="sm"
            variant="ghost"
            onPress={() => setEditing(true)}
          />
          {a && a.points != null && !a.isCorrect ? (
            <Button
              label="Log mistake"
              icon={NotebookPen}
              size="sm"
              variant="ghost"
              onPress={() => router.push({ pathname: '/mistake-form', params: { attemptId, questionId: q.id } })}
            />
          ) : null}
        </View>
      )}
    </Card>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="label" tone="muted">
        {title}
      </Text>
      {children}
    </View>
  );
}

function CodeBlock({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.code, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
      <Text selectable style={{ fontFamily: fontFamily.mono, fontSize: 13, lineHeight: 19, color: colors.text }}>
        {text}
      </Text>
    </View>
  );
}

function AnswerView({ question: q, response }: { question: Question; response: string | null }) {
  const { colors } = useTheme();
  const key = q.key;
  if (!hasResponse(key, response)) {
    if (key.type !== 'multiple_choice') {
      return (
        <Text variant="small" tone="muted">
          No answer
        </Text>
      );
    }
  }
  switch (key.type) {
    case 'multiple_choice': {
      const picked = parseChoice(response);
      return (
        <View style={{ gap: space[2] }}>
          {!picked.length ? (
            <Text variant="small" tone="muted">
              No option selected
            </Text>
          ) : null}
          {key.options.map((o, i) => {
            const chosen = picked.includes(i);
            const correct = key.correct.includes(i);
            const color = correct ? colors.positive : chosen ? colors.danger : colors.hairline;
            const Icon = correct ? Check : chosen ? X : null;
            return (
              <View
                key={i}
                style={[styles.option, { borderColor: color, backgroundColor: chosen ? colors.accentSoft : 'transparent' }]}
                accessible
                accessibilityLabel={`${optionLetter(i)}. ${o}. ${chosen ? 'Your choice' : 'Not chosen'}${correct ? ', correct' : ''}`}
              >
                <Text variant="label" tone="muted" style={{ width: 16 }}>
                  {optionLetter(i)}
                </Text>
                <View style={{ flex: 1 }}>
                  <RichText text={o} />
                </View>
                {Icon ? <Icon size={iconSize.sm} color={color} strokeWidth={2.25} /> : null}
                {chosen ? (
                  <Text variant="caption" tone="secondary">
                    Your choice
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      );
    }
    case 'true_false':
      return (
        <Text variant="body">
          {response === 'true' ? 'True' : 'False'}
          <Text variant="small" tone="muted">
            {`   (correct: ${key.correct ? 'True' : 'False'})`}
          </Text>
        </Text>
      );
    case 'short_answer':
      return (
        <Text variant="body" selectable>
          {response}
        </Text>
      );
    case 'math':
      return <RichText text={response!.includes('$') ? response! : `$${response}$`} selectable />;
    case 'code':
      return <CodeBlock text={response ?? ''} />;
    case 'handwritten':
      return <HandwritingPad key={response ?? ''} initial={parseHandwriting(response)} readOnly />;
  }
}

function OverrideEditor({ attemptId, question: q, answer: a, onDone }: { attemptId: string; question: Question; answer: AttemptAnswer | undefined; onDone: () => void }) {
  const { colors } = useTheme();
  const [points, setPoints] = useState(a?.points ?? 0);
  const [correct, setCorrect] = useState(a?.isCorrect ?? false);
  const [saving, setSaving] = useState(false);
  const step = q.points >= 4 ? 0.5 : q.points >= 1 ? 0.25 : 0.05;
  const save = async () => {
    setSaving(true);
    try {
      await mutate(['practice'], () => practiceRepo.overrideAnswer(db(), attemptId, q.id, { points, isCorrect: correct }));
      onDone();
    } catch (e) {
      showError(e, 'The grade could not be saved');
      setSaving(false);
    }
  };
  return (
    <View style={[styles.override, { borderColor: colors.hairline, backgroundColor: colors.raised }]}>
      <Stepper label="Points" value={points} onChange={(p) => {
        setPoints(p);
        setCorrect(p >= q.points);
      }} min={0} max={q.points} step={step} format={(n) => `${formatPoints(n)} / ${formatPoints(q.points)}`} />
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Marked as" />
        <SegmentedControl
          accessibilityLabel="Marked as"
          value={correct ? 'correct' : 'incorrect'}
          onChange={(v) => setCorrect(v === 'correct')}
          options={[
            { value: 'correct', label: 'Correct' },
            { value: 'incorrect', label: 'Not fully correct' },
          ]}
        />
      </View>
      <View style={styles.overrideActions}>
        <Button label="Cancel" variant="ghost" size="sm" onPress={onDone} />
        <Button label="Save grade" variant="primary" size="sm" loading={saving} onPress={save} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline', gap: space[3] },
  badges: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 44,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.md,
    borderWidth: 1,
  },
  code: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[3] },
  override: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[4], gap: space[4] },
  overrideActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] },
});
