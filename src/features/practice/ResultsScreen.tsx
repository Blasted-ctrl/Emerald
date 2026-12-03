import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { RotateCcw, Settings, Sparkles, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, EmptyState, Screen, SectionHeader, Text } from '@/components/ui';
import { db } from '@/database/client';
import { practiceRepo, type AttemptDetail } from '@/database/repositories/practice';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { isAbort } from '@/services/ai/client';
import { useAiConfigured } from '@/services/ai/connection';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { fontFamily, space } from '@/theme/tokens';
import { format, formatDuration } from '@/utils/date';

import { gradeAttemptWithAi, pendingQuestions } from './aiGrading';
import { formatRatio, RatioBar, useRatioColor } from './components';
import { formatPoints, QUESTION_TYPE_LABELS } from './model';
import { ResultQuestion } from './ResultQuestion';

export function ResultsScreen() {
  const { attemptId } = useLocalSearchParams<{ attemptId: string }>();
  const { data, loading, error, reload } = useQuery(() => practiceRepo.getAttempt(db(), attemptId), ['practice'], [attemptId]);
  if (loading) return <Screen title="" back>{null}</Screen>;
  if (error || !data) {
    return (
      <Screen title="Results" back>
        <Card>
          <EmptyState
            icon={X}
            title={error ? 'These results could not be loaded' : 'This attempt no longer exists'}
            body={error?.message}
            action={error ? <Button label="Try again" onPress={reload} /> : undefined}
          />
        </Card>
      </Screen>
    );
  }
  if (data.attempt.submittedAt == null) return <Redirect href={`/exams/attempt/${attemptId}`} />;
  return <Results detail={data} />;
}

type TopicRow = { topic: string; earned: number; possible: number; pending: number };

function topicBreakdown(detail: AttemptDetail): TopicRow[] {
  const map = new Map<string, TopicRow>();
  for (const q of detail.questions) {
    const name = q.topic?.trim() || 'No topic';
    const row = map.get(name.toLowerCase()) ?? { topic: name, earned: 0, possible: 0, pending: 0 };
    const a = detail.answers[q.id];
    if (a?.points == null && a?.response) row.pending++;
    else {
      row.earned += a?.points ?? 0;
      row.possible += q.points;
    }
    map.set(name.toLowerCase(), row);
  }
  return [...map.values()].sort((x, y) => (x.possible ? x.earned / x.possible : 1) - (y.possible ? y.earned / y.possible : 1));
}

function Results({ detail }: { detail: AttemptDetail }) {
  const router = useRouter();
  const { twoColumns } = useLayout();
  const aiReady = useAiConfigured();
  const { attempt, exam, questions } = detail;
  const ratio = attempt.maxScore ? (attempt.score ?? 0) / attempt.maxScore : null;
  const scoreColor = useRatioColor(ratio);
  const pending = pendingQuestions(detail);
  const [grading, setGrading] = useState<{ done: number; total: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const topics = topicBreakdown(detail);
  const correct = questions.filter((q) => detail.answers[q.id]?.isCorrect).length;

  const gradeWithAi = async () => {
    const n = pending.length;
    const handwritten = pending.filter((q) => q.key.type === 'handwritten').length;
    const ok = await confirm({
      title: `Grade ${n} answer${n === 1 ? '' : 's'} with AI?`,
      message: `Your answers to ${n} question${n === 1 ? '' : 's'} will be sent to your AI server and OpenAI for grading, together with the questions and answer keys.`,
      details: [
        ...pending.slice(0, 8).map((q) => `Question ${questions.indexOf(q) + 1}: ${QUESTION_TYPE_LABELS[q.key.type]}`),
        ...(pending.length > 8 ? [`and ${pending.length - 8} more`] : []),
        ...(handwritten ? [`${handwritten} handwritten answer${handwritten === 1 ? ' is' : 's are'} sent as ${handwritten === 1 ? 'an image' : 'images'}`] : []),
      ],
      confirmLabel: 'Send for grading',
    });
    if (!ok) return;
    const controller = new AbortController();
    abort.current = controller;
    setGrading({ done: 0, total: n });
    try {
      const r = await gradeAttemptWithAi(attempt.id, {
        signal: controller.signal,
        onProgress: (done, total) => setGrading({ done, total }),
      });
      showToast({
        message:
          r.graded === r.total
            ? `${r.graded} answer${r.graded === 1 ? '' : 's'} graded by AI. You can adjust any grade.`
            : `${r.graded} of ${r.total} graded. Grade the rest by hand.`,
      });
    } catch (e) {
      if (!isAbort(e)) showError(e, 'AI grading failed');
    } finally {
      abort.current = null;
      setGrading(null);
    }
  };

  return (
    <Screen
      back
      eyebrow="Results"
      title={exam.title}
      subtitle={[
        attempt.mode === 'simulation' ? 'Simulation' : 'Practice',
        format.dateTime(attempt.submittedAt!),
        attempt.durationSeconds != null ? formatDuration(attempt.durationSeconds) : null,
        attempt.timeLimitMinutes ? `limit ${attempt.timeLimitMinutes} min` : null,
      ]
        .filter(Boolean)
        .join('  ·  ')}
      actions={<Button label="Retake" icon={RotateCcw} variant="primary" onPress={() => router.push({ pathname: '/exams/start', params: { examId: exam.id } })} />}
    >
      <View style={[styles.columns, !twoColumns && styles.stack]}>
        <View style={[styles.main, { gap: space[5] }]}>
          {questions.map((q, i) => (
            <ResultQuestion key={q.id} attemptId={attempt.id} question={q} index={i} answer={detail.answers[q.id]} />
          ))}
        </View>
        <View style={[styles.side, { gap: space[6] }]}>
          <Card>
            <Text variant="caption" tone="muted">
              Score
            </Text>
            <Text variant="figure" tabular style={{ color: scoreColor, fontSize: 40, lineHeight: 46 }} accessibilityLabel={`Score ${formatRatio(ratio)}`}>
              {formatRatio(ratio)}
            </Text>
            <Text variant="body" tabular style={{ fontFamily: fontFamily.monoMedium }}>
              {formatPoints(attempt.score ?? 0)} / {formatPoints(attempt.maxScore ?? 0)} pts
            </Text>
            <Text variant="small" tone="secondary" style={{ marginTop: space[1] }}>
              {correct} of {questions.length} fully correct
              {pending.length ? ` · ${pending.length} waiting for grading` : ''}
            </Text>
            {pending.length ? (
              <View style={{ gap: space[2], marginTop: space[4] }}>
                <Text variant="caption" tone="muted">
                  Pending answers are not counted in the score yet. Grade them with AI or by hand with Grade manually.
                </Text>
                {aiReady ? (
                  grading ? (
                    <View style={styles.row}>
                      <Button label={`Grading ${grading.done}/${grading.total}`} loading variant="primary" />
                      <Button label="Stop" variant="ghost" onPress={() => abort.current?.abort()} />
                    </View>
                  ) : (
                    <Button label={`Grade ${pending.length} with AI`} icon={Sparkles} variant="primary" onPress={gradeWithAi} />
                  )
                ) : (
                  <Button label="Connect AI in Settings" icon={Settings} onPress={() => router.push('/settings')} />
                )}
              </View>
            ) : null}
          </Card>
          <Card>
            <SectionHeader title="By topic" />
            <View style={{ gap: space[4] }}>
              {topics.map((t) => {
                const r = t.possible ? t.earned / t.possible : null;
                return (
                  <View key={t.topic} style={{ gap: space[2] }} accessible accessibilityLabel={`${t.topic}: ${formatRatio(r)}${t.pending ? `, ${t.pending} pending` : ''}`}>
                    <View style={styles.row}>
                      <Text variant="small" numberOfLines={1} style={{ flex: 1 }}>
                        {t.topic}
                      </Text>
                      <Text variant="mono" tone="secondary" tabular>
                        {formatPoints(t.earned)}/{formatPoints(t.possible)}
                        {t.pending ? ` +${t.pending} pending` : ''}
                      </Text>
                    </View>
                    {r != null ? <RatioBar ratio={r} /> : null}
                  </View>
                );
              })}
            </View>
          </Card>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', gap: space[6], alignItems: 'flex-start' },
  stack: { flexDirection: 'column-reverse', alignItems: 'stretch' },
  main: { flex: 3, minWidth: 0, alignSelf: 'stretch' },
  side: { flex: 2, minWidth: 0, alignSelf: 'stretch', maxWidth: 420 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
});
