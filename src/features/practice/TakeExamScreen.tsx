import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight, CircleCheck, Flag, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RichText } from '@/components/rich';
import { Button, Card, EmptyState, IconButton, Screen, Text } from '@/components/ui';
import { db } from '@/database/client';
import { practiceRepo, type AttemptDetail } from '@/database/repositories/practice';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { mutate, useDataStore } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { layout, radius, space } from '@/theme/tokens';

import { AnswerInput } from './AnswerInput';
import { Badge } from './components';
import { useFlags, useFlagStore } from './flagStore';
import type { Grade } from './grading';
import { describeKey, formatPoints, hasResponse, QUESTION_TYPE_LABELS } from './model';
import { discardAttempt } from './OpenAttempts';
import { ExamTimer, QuestionNavigator, type NavStatus } from './QuestionNavigator';

const TEXT_SAVE_DELAY = 600;

export function TakeExamScreen() {
  const { attemptId } = useLocalSearchParams<{ attemptId: string }>();
  const router = useRouter();
  // Loaded once: this screen owns the answers while it is open.
  const { data, loading, error, reload } = useQuery(() => practiceRepo.getAttempt(db(), attemptId), [], [attemptId]);
  if (loading) return <Screen title="" back>{null}</Screen>;
  if (error || !data) {
    return (
      <Screen title="Practice exam" back>
        <Card>
          <EmptyState
            icon={X}
            title={error ? 'This attempt could not be loaded' : 'This attempt no longer exists'}
            body={error?.message}
            action={error ? <Button label="Try again" onPress={reload} /> : undefined}
          />
        </Card>
      </Screen>
    );
  }
  if (data.attempt.submittedAt != null) return <Redirect href={`/exams/results/${attemptId}`} />;
  if (!data.questions.length) {
    return (
      <Screen title={data.exam.title} back>
        <Card>
          <EmptyState
            icon={X}
            title="This exam has no questions any more"
            body="Its questions were deleted after this attempt started."
            action={<Button label="Discard attempt" variant="danger" onPress={async () => (await discardAttempt({ id: attemptId })) && router.back()} />}
          />
        </Card>
      </Screen>
    );
  }
  return <TakeExam key={attemptId} detail={data} />;
}

type SaveState = 'saved' | 'saving' | 'error';

/** A grade stored for an open attempt means the answer was checked in practice mode. */
function initialChecks(detail: AttemptDetail): Record<string, Grade> {
  const out: Record<string, Grade> = {};
  for (const [qid, a] of Object.entries(detail.answers)) {
    if (a.feedback || a.grader) out[qid] = { isCorrect: a.isCorrect, points: a.points, needsReview: a.points == null, feedback: a.feedback };
  }
  return out;
}

function TakeExam({ detail }: { detail: AttemptDetail }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { isTablet, gutter } = useLayout();
  const { attempt, exam, questions } = detail;
  const practice = attempt.mode === 'practice';

  const [index, setIndex] = useState(0);
  const [responses, setResponses] = useState<Record<string, string | null>>(() =>
    Object.fromEntries(Object.entries(detail.answers).map(([qid, a]) => [qid, a.response])),
  );
  const [checks, setChecks] = useState<Record<string, Grade>>(() => initialChecks(detail));
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const flags = useFlags(attempt.id);
  const toggleFlag = useFlagStore((s) => s.toggle);

  // ---- Autosave ---------------------------------------------------------------
  const pending = useRef(new Map<string, { value: string | null; timer: ReturnType<typeof setTimeout> }>());
  const chain = useRef<Promise<void>>(Promise.resolve());
  const submitted = useRef(false);

  const write = useCallback(
    (qid: string, value: string | null) => {
      setSaveState('saving');
      chain.current = chain.current
        .then(() => practiceRepo.saveAnswer(db(), attempt.id, qid, value))
        .then(
          () => {
            if (!pending.current.size) setSaveState('saved');
          },
          (e: unknown) => {
            setSaveState('error');
            showError(e, 'Your answer could not be saved');
          },
        );
    },
    [attempt.id],
  );

  const flush = useCallback(() => {
    for (const [qid, p] of pending.current) {
      clearTimeout(p.timer);
      if (!submitted.current) write(qid, p.value);
    }
    pending.current.clear();
    return chain.current;
  }, [write]);

  const setResponse = (qid: string, value: string | null, immediate: boolean) => {
    setResponses((r) => ({ ...r, [qid]: value }));
    const existing = pending.current.get(qid);
    if (existing) clearTimeout(existing.timer);
    if (immediate) {
      pending.current.delete(qid);
      write(qid, value);
    } else {
      setSaveState('saving');
      pending.current.set(qid, { value, timer: setTimeout(() => {
        pending.current.delete(qid);
        write(qid, value);
      }, TEXT_SAVE_DELAY) });
    }
  };

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') flush();
    });
    return () => {
      sub.remove();
      flush().finally(() => useDataStore.getState().invalidate('practice'));
    };
  }, [flush]);

  // ---- Actions ----------------------------------------------------------------
  const submit = useCallback(
    async (reason: 'user' | 'time') => {
      if (submitted.current) return;
      submitted.current = true;
      setSubmitting(true);
      try {
        await flush();
        await mutate(['practice'], () => practiceRepo.submitAttempt(db(), attempt.id));
        useFlagStore.getState().clear(attempt.id);
        if (reason === 'time') showToast({ message: 'Time is up. Your answers were submitted.' });
        router.replace(`/exams/results/${attempt.id}`);
      } catch (e) {
        submitted.current = false;
        setSubmitting(false);
        showError(e, 'The exam could not be submitted');
      }
    },
    [attempt.id, flush, router],
  );

  const askSubmit = async () => {
    const unanswered = questions.filter((q) => !hasResponse(q.key, responses[q.id] ?? null)).length;
    const details = [
      unanswered ? `${unanswered} of ${questions.length} question${questions.length === 1 ? '' : 's'} unanswered (scored 0)` : 'All questions answered',
      ...(flags.length ? [`${flags.length} flagged for review`] : []),
    ];
    const ok = await confirm({
      title: 'Submit this exam?',
      message: 'You cannot change your answers after submitting.',
      details,
      confirmLabel: 'Submit',
    });
    if (ok) submit('user');
  };

  const q = questions[index]!;
  const response = responses[q.id] ?? null;
  const check = practice ? checks[q.id] : undefined;
  const answeredCount = questions.filter((x) => hasResponse(x.key, responses[x.id] ?? null)).length;

  const runCheck = async () => {
    if (checking) return;
    setChecking(true);
    try {
      await flush();
      const grade = await practiceRepo.checkAnswer(db(), attempt.id, q.id);
      setChecks((c) => ({ ...c, [q.id]: grade }));
    } catch (e) {
      showError(e, 'The answer could not be checked');
    } finally {
      setChecking(false);
    }
  };

  const status = (i: number): NavStatus | null => {
    const g = practice ? checks[questions[i]!.id] : undefined;
    if (!g) return null;
    if (g.needsReview) return 'review';
    if (g.isCorrect) return 'correct';
    return (g.points ?? 0) > 0 ? 'partial' : 'wrong';
  };

  const deadline = attempt.timeLimitMinutes != null ? attempt.startedAt + attempt.timeLimitMinutes * 60_000 : null;
  const onExpire = useCallback(() => {
    submit('time');
  }, [submit]);

  const navigator = (
    <QuestionNavigator
      count={questions.length}
      current={index}
      horizontal={!isTablet}
      answered={(i) => hasResponse(questions[i]!.key, responses[questions[i]!.id] ?? null)}
      flagged={(i) => flags.includes(questions[i]!.id)}
      status={practice ? status : undefined}
      onSelect={setIndex}
    />
  );

  const flagged = flags.includes(q.id);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + space[3], paddingHorizontal: gutter, borderColor: colors.hairline }]}>
        <IconButton
          icon={ChevronLeft}
          label="Leave exam. Answers are saved"
          onPress={() => {
            flush();
            router.back();
          }}
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="title" numberOfLines={1}>
            {exam.title}
          </Text>
          <Text variant="caption" tone={saveState === 'error' ? 'danger' : 'muted'} style={{ fontVariant: ['tabular-nums'] }}>
            {practice ? 'Practice' : 'Simulation'} · {answeredCount}/{questions.length} answered ·{' '}
            {saveState === 'saving' ? 'Saving' : saveState === 'error' ? 'Not saved' : 'Saved'}
          </Text>
        </View>
        {deadline != null ? <ExamTimer deadline={deadline} onExpire={onExpire} /> : null}
        <Button label="Submit" variant="primary" loading={submitting} onPress={askSubmit} />
      </View>
      {!isTablet ? <View style={{ paddingHorizontal: gutter, paddingVertical: space[2] }}>{navigator}</View> : null}
      <View style={styles.body}>
        {isTablet ? (
          <ScrollView style={[styles.navColumn, { borderColor: colors.hairline }]} contentContainerStyle={{ padding: space[5], gap: space[4] }}>
            <Text variant="label" tone="muted">
              Questions
            </Text>
            {navigator}
            <View style={{ gap: space[1] }}>
              <Legend color={colors.accentSoft} label="Answered" />
              <Legend color={colors.raised} label="Not answered" />
              <Text variant="caption" tone="muted">
                Flag a question to come back to it.
              </Text>
            </View>
          </ScrollView>
        ) : null}
        <ScrollView
          style={{ flex: 1 }}
          scrollEnabled={scrollEnabled}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: space[5], paddingBottom: insets.bottom + space[16] }}
        >
          <View style={styles.content}>
            <View style={styles.qHead}>
              <Text variant="label" tone="muted" tabular style={{ flex: 1 }}>
                Question {index + 1} of {questions.length} · {QUESTION_TYPE_LABELS[q.key.type]} · {formatPoints(q.points)} pt{q.points === 1 ? '' : 's'}
                {q.topic ? ` · ${q.topic}` : ''}
              </Text>
              <Button
                label={flagged ? 'Flagged' : 'Flag'}
                icon={Flag}
                size="sm"
                variant={flagged ? 'secondary' : 'ghost'}
                accessibilityHint="Marks this question to review before submitting"
                onPress={() => toggleFlag(attempt.id, q.id)}
              />
            </View>
            <RichText text={q.prompt} selectable />
            <AnswerInput
              key={q.id}
              question={q}
              response={response}
              onChange={(v, immediate) => setResponse(q.id, v, immediate)}
              disabled={submitting || !!check}
              onDrawingChange={(d) => setScrollEnabled(!d)}
              reveal={!!check}
            />
            {practice ? (
              check ? (
                <CheckResult grade={check} questionKey={describeKey(q.key)} explanation={q.explanation} showKey={q.key.type !== 'multiple_choice' && q.key.type !== 'true_false'} />
              ) : (
                <View style={styles.row}>
                  <Button
                    label="Check answer"
                    icon={CircleCheck}
                    loading={checking}
                    disabled={!hasResponse(q.key, response)}
                    onPress={runCheck}
                  />
                  <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                    Checking locks this answer and shows the explanation.
                  </Text>
                </View>
              )
            ) : null}
            <View style={[styles.pager, { borderColor: colors.hairline }]}>
              <Button label="Previous" icon={ChevronLeft} variant="ghost" disabled={index === 0} onPress={() => setIndex(index - 1)} />
              <View style={{ flex: 1 }} />
              {index < questions.length - 1 ? (
                <Button label="Next" icon={ChevronRight} onPress={() => setIndex(index + 1)} />
              ) : (
                <Button label="Review and submit" variant="primary" loading={submitting} onPress={askSubmit} />
              )}
            </View>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.legend}>
      <View style={[styles.legendSwatch, { backgroundColor: color, borderColor: colors.hairline }]} />
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </View>
  );
}

function CheckResult({ grade, questionKey, explanation, showKey }: { grade: Grade; questionKey: string; explanation: string; showKey: boolean }) {
  const { colors } = useTheme();
  const tone = grade.needsReview ? 'warning' : grade.isCorrect ? 'positive' : (grade.points ?? 0) > 0 ? 'warning' : 'danger';
  const title = grade.needsReview ? 'Needs review' : grade.isCorrect ? 'Correct' : (grade.points ?? 0) > 0 ? 'Partly correct' : 'Incorrect';
  return (
    <View style={[styles.check, { borderColor: colors.hairline, backgroundColor: colors.surface }]} accessibilityLiveRegion="polite">
      <View style={styles.row}>
        <Badge label={title} tone={tone} />
        {grade.points != null ? (
          <Text variant="small" tone="secondary" tabular>
            {formatPoints(grade.points)} pts
          </Text>
        ) : null}
      </View>
      {grade.needsReview ? (
        <Text variant="small" tone="secondary">
          {grade.feedback} It is graded after you submit, by AI if you choose or by you.
        </Text>
      ) : null}
      {showKey ? (
        <View style={{ gap: space[1] }}>
          <Text variant="label" tone="muted">
            Expected answer
          </Text>
          <RichText text={questionKey} size="small" selectable />
        </View>
      ) : null}
      {explanation ? (
        <View style={{ gap: space[1] }}>
          <Text variant="label" tone="muted">
            Explanation
          </Text>
          <RichText text={explanation} size="small" selectable />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingBottom: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  body: { flex: 1, flexDirection: 'row' },
  navColumn: { width: 236, flexGrow: 0, borderRightWidth: StyleSheet.hairlineWidth },
  content: { width: '100%', maxWidth: layout.formMaxWidth + 260, alignSelf: 'center', gap: space[5] },
  qHead: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  pager: { flexDirection: 'row', alignItems: 'center', gap: space[2], borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[4] },
  check: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: space[4], gap: space[3] },
  legend: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  legendSwatch: { width: 14, height: 14, borderRadius: 4, borderWidth: StyleSheet.hairlineWidth },
});
