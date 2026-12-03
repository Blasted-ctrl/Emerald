import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowDown, ArrowUp, History, ListPlus, Network, Pencil, Play, Plus, Trash2, X } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { RichText } from '@/components/rich';
import { Button, Card, CourseTab, Divider, EmptyState, IconButton, PressableScale, Screen, SectionHeader, Text } from '@/components/ui';
import { db } from '@/database/client';
import { practiceRepo, type Attempt } from '@/database/repositories/practice';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';
import { format, formatDuration } from '@/utils/date';

import { ASSESSMENT_LABELS } from './assessment';
import { assessmentMix, blueprintCoverage, type BlueprintSpec } from './blueprint';
import { Badge, formatRatio, useRatioColor } from './components';
import { examMeta } from './ExamCard';
import { formatPoints, QUESTION_TYPE_LABELS, type Question } from './model';
import { discardAttempt } from './OpenAttempts';

async function loadExam(id: string) {
  const exam = await practiceRepo.get(db(), id);
  if (!exam) return null;
  const [questions, attempts] = await Promise.all([practiceRepo.listQuestions(db(), id), practiceRepo.listAttempts(db(), id)]);
  return { exam, questions, attempts };
}

/** First line of a prompt without Markdown/LaTeX markers, for compact lists. */
export function promptPreview(prompt: string): string {
  return prompt
    .replace(/\$\$?([^$]*)\$\$?/g, '$1')
    .replace(/[#*_`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function ExamDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { twoColumns } = useLayout();
  const { data, loading, error, reload } = useQuery(() => loadExam(id), ['practice', 'courses'], [id]);

  if (loading) return <Screen title="" back>{null}</Screen>;
  if (error || !data) {
    return (
      <Screen title="Practice exam" back>
        <Card>
          <EmptyState
            icon={X}
            title={error ? 'This exam could not be loaded' : 'This exam no longer exists'}
            body={error?.message}
            action={error ? <Button label="Try again" onPress={reload} /> : undefined}
          />
        </Card>
      </Screen>
    );
  }

  const { exam, questions, attempts } = data;
  const open = attempts.find((a) => a.submittedAt == null);
  const subtitle = [exam.courseName ?? 'No course', examMeta(exam), exam.difficulty ? exam.difficulty[0]!.toUpperCase() + exam.difficulty.slice(1) : null]
    .filter(Boolean)
    .join('  ·  ');

  return (
    <Screen
      back
      title={exam.title}
      subtitle={subtitle}
      leading={exam.courseColor ? <CourseTab color={exam.courseColor} height={44} /> : undefined}
      actions={
        <>
          <Button label="Connections" icon={Network} variant="ghost" onPress={() => router.push({ pathname: '/connections', params: { from: `practice:${exam.id}` } })} />
          <Button label="Edit" icon={Pencil} onPress={() => router.push({ pathname: '/exams/edit', params: { id: exam.id } })} />
          {open ? (
            <Button label="Resume" icon={Play} variant="primary" onPress={() => router.push(`/exams/attempt/${open.id}`)} />
          ) : (
            <Button
              label="Start"
              icon={Play}
              variant="primary"
              disabled={!questions.length}
              accessibilityHint={questions.length ? undefined : 'Add a question first'}
              onPress={() => router.push({ pathname: '/exams/start', params: { examId: exam.id } })}
            />
          )}
        </>
      }
    >
      <View style={[styles.columns, !twoColumns && styles.stack]}>
        <View style={[styles.main, { gap: space[6] }]}>
          {exam.description ? (
            <Text variant="body" tone="secondary">
              {exam.description}
            </Text>
          ) : null}
          <Card>
            <SectionHeader
              title="Questions"
              detail={questions.length ? String(questions.length) : undefined}
              action={<Button label="Add" icon={Plus} size="sm" onPress={() => router.push({ pathname: '/exams/question', params: { examId: exam.id } })} />}
            />
            {questions.length ? (
              questions.map((q, i) => (
                <View key={q.id}>
                  {i > 0 ? <Divider /> : null}
                  <QuestionRow
                    question={q}
                    index={i}
                    count={questions.length}
                    onPress={() => router.push({ pathname: '/exams/question', params: { examId: exam.id, id: q.id } })}
                  />
                </View>
              ))
            ) : (
              <EmptyState
                compact
                icon={ListPlus}
                title="No questions yet"
                body="Add multiple choice, true or false, short answer, maths, code or handwritten questions."
                action={<Button label="Add a question" icon={Plus} variant="primary" onPress={() => router.push({ pathname: '/exams/question', params: { examId: exam.id } })} />}
              />
            )}
          </Card>
        </View>
        <View style={[styles.side, { gap: space[6] }]}>
          <Card>
            <SectionHeader title="Attempts" detail={exam.attemptCount ? String(exam.attemptCount) : undefined} />
            {attempts.length ? (
              attempts.map((a, i) => (
                <View key={a.id}>
                  {i > 0 ? <Divider /> : null}
                  <AttemptRow attempt={a} />
                </View>
              ))
            ) : (
              <EmptyState compact icon={History} title="Not attempted yet" body="Your score, time and answers are kept for every attempt." />
            )}
          </Card>
          <AssessmentPanel exam={exam} questions={questions} />
          {exam.sources.length ? (
            <Card>
              <SectionHeader title="Generated from" />
              <View style={{ gap: space[2] }}>
                {exam.sources.map((s) => (
                  <Text key={s} variant="small" tone="secondary">
                    {s}
                  </Text>
                ))}
              </View>
            </Card>
          ) : null}
        </View>
      </View>
    </Screen>
  );
}

/** What the questions test, and how they match the blueprint the exam was made from. */
function AssessmentPanel({ exam, questions }: { exam: { blueprint: BlueprintSpec | null }; questions: Question[] }) {
  if (!questions.length) return null;
  const mix = assessmentMix(questions);
  const coverage = exam.blueprint ? blueprintCoverage(exam.blueprint, questions) : null;
  return (
    <Card>
      <SectionHeader title="What it tests" />
      <View style={{ gap: space[2] }}>
        {mix.map((m) => (
          <View key={m.assessment ?? 'none'} style={styles.mixRow}>
            <Text variant="small" tone={m.assessment ? 'primary' : 'muted'} style={{ flex: 1 }}>
              {m.assessment ? ASSESSMENT_LABELS[m.assessment] : 'Not set'}
            </Text>
            <Text variant="mono" tone="muted" tabular>
              {m.count}
            </Text>
          </View>
        ))}
      </View>
      {coverage ? (
        <View style={{ gap: space[2], marginTop: space[4] }}>
          <Text variant="label">{coverage.complete ? 'Matches its blueprint' : 'Blueprint coverage'}</Text>
          {coverage.rows.map((r, i) => (
            <View key={i} style={styles.mixRow}>
              <Text variant="small" style={{ flex: 1 }}>
                {ASSESSMENT_LABELS[r.assessment]} · {QUESTION_TYPE_LABELS[r.format]}
              </Text>
              <Text variant="mono" tone={r.have < r.wanted ? 'warning' : 'muted'} tabular>
                {r.have}/{r.wanted}
              </Text>
            </View>
          ))}
          {coverage.extra ? (
            <Text variant="small" tone="muted">
              {coverage.extra} {coverage.extra === 1 ? 'question is' : 'questions are'} outside the blueprint.
            </Text>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

function QuestionRow({ question: q, index, count, onPress }: { question: Question; index: number; count: number; onPress: () => void }) {
  const { colors } = useTheme();
  const move = (to: number) => mutate(['practice'], () => practiceRepo.moveQuestion(db(), q.id, to)).catch(showError);
  return (
    <View style={styles.qRow}>
      <PressableScale
        static
        accessibilityRole="button"
        accessibilityLabel={`Question ${index + 1}, ${QUESTION_TYPE_LABELS[q.key.type]}, ${formatPoints(q.points)} points. Edit`}
        onPress={onPress}
        style={({ pressed }) => [styles.qMain, pressed && { backgroundColor: colors.raised }]}
      >
        <Text variant="mono" tone="muted" tabular style={styles.qNumber}>
          {index + 1}
        </Text>
        <View style={{ flex: 1, gap: 2 }}>
          {/* Rendered so formulas read as maths; long prompts are cut to their first paragraph. */}
          <RichText text={q.prompt.split(/\n\s*\n/)[0] ?? q.prompt} size="small" />
          <Text variant="caption" tone="muted">
            {[q.assessment ? ASSESSMENT_LABELS[q.assessment] : null, QUESTION_TYPE_LABELS[q.key.type], `${formatPoints(q.points)} pt${q.points === 1 ? '' : 's'}`, q.topic].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </PressableScale>
      <IconButton icon={ArrowUp} label={`Move question ${index + 1} up`} disabled={index === 0} onPress={() => move(index - 1)} />
      <IconButton icon={ArrowDown} label={`Move question ${index + 1} down`} disabled={index === count - 1} onPress={() => move(index + 1)} />
    </View>
  );
}

function AttemptRow({ attempt: a }: { attempt: Attempt }) {
  const router = useRouter();
  const ratio = a.submittedAt != null && a.maxScore ? (a.score ?? 0) / a.maxScore : null;
  const color = useRatioColor(ratio);
  if (a.submittedAt == null) {
    return (
      <View style={styles.aRow}>
        <View style={{ flex: 1, gap: 2 }}>
          <Badge label="In progress" tone="warning" />
          <Text variant="caption" tone="muted">
            {a.mode === 'simulation' ? 'Simulation' : 'Practice'} · started {format.dateTime(a.startedAt)}
          </Text>
        </View>
        <IconButton icon={Trash2} label="Discard unfinished attempt" onPress={() => discardAttempt(a)} />
        <Button label="Resume" size="sm" onPress={() => router.push(`/exams/attempt/${a.id}`)} />
      </View>
    );
  }
  return (
    <PressableScale
      static
      accessibilityRole="button"
      accessibilityLabel={`Attempt on ${format.dateTime(a.submittedAt)}, ${formatRatio(ratio)}. Open results`}
      onPress={() => router.push(`/exams/results/${a.id}`)}
      style={styles.aRow}
    >
      <Text variant="title" tabular style={[styles.aScore, { color }]}>
        {formatRatio(ratio)}
      </Text>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="small" tabular>
          {formatPoints(a.score ?? 0)}/{formatPoints(a.maxScore ?? 0)} pts · {a.durationSeconds != null ? formatDuration(a.durationSeconds) : '–'}
        </Text>
        <Text variant="caption" tone="muted">
          {a.mode === 'simulation' ? 'Simulation' : 'Practice'} · {format.dateTime(a.submittedAt)}
        </Text>
      </View>
      {a.pendingCount ? <Badge label={`${a.pendingCount} to grade`} tone="warning" /> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', gap: space[6], alignItems: 'flex-start' },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  main: { flex: 3, minWidth: 0, alignSelf: 'stretch' },
  side: { flex: 2, minWidth: 0, alignSelf: 'stretch' },
  qRow: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  mixRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  qMain: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: space[3], paddingVertical: space[3], minHeight: 56, borderRadius: 8 },
  qNumber: { width: 24, paddingTop: 3, textAlign: 'right' },
  aRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 60, paddingVertical: space[2] },
  aScore: { width: 56 },
});
