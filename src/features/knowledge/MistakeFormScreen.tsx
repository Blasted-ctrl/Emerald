import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, DateTimeField, Dot, FieldLabel, FormSheet, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { knowledgeRepo, type Concept, type Mistake, type MistakeInput } from '@/database/repositories/knowledge';
import { conceptIdsFor } from '@/database/repositories/learningEvidence';
import { practiceRepo } from '@/database/repositories/practice';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { Badge, Chip, Stepper } from '@/features/practice/components';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { Course } from '@/types/models';
import { format } from '@/utils/date';

import { setMistakeStatus } from './actions';
import { MISTAKE_TONES } from './ConceptDetail';
import { draftFromAnswer } from './drafts';
import {
  allowedTransitions,
  DAY_MS,
  ERROR_TYPE_LABELS,
  ERROR_TYPES,
  EVIDENCE_KIND_LABELS,
  MISTAKE_STATUS_LABELS,
  REASSESS_AFTER_DAYS,
  type ErrorType,
  type EvidenceKind,
  type MistakeStatus,
} from './model';

type Loaded = { courses: Course[]; concepts: Concept[]; mistake: Mistake | null; draft: MistakeInput | null };
type Params = { id?: string; attemptId?: string; questionId?: string; conceptId?: string; problem?: string; errorType?: string; cause?: string };

async function load(params: Params): Promise<Loaded> {
  const [courses, concepts] = await Promise.all([coursesRepo.list(db()), knowledgeRepo.listConcepts(db())]);
  if (params.id) return { courses, concepts, mistake: await knowledgeRepo.getMistake(db(), params.id), draft: null };
  if (params.attemptId && params.questionId) {
    const detail = await practiceRepo.getAttempt(db(), params.attemptId);
    const index = detail?.questions.findIndex((q) => q.id === params.questionId) ?? -1;
    if (detail && index >= 0) {
      const question = detail.questions[index]!;
      const answer = detail.answers[question.id];
      // One journal entry per answer: open the existing one instead of a duplicate.
      const existing = answer ? await knowledgeRepo.mistakeForSource(db(), 'exam_answer', answer.id) : null;
      if (existing) return { courses, concepts, mistake: await knowledgeRepo.getMistake(db(), existing), draft: null };
      const conceptIds = await conceptIdsFor(db(), { topicId: null, topicName: question.topic, courseId: detail.exam.courseId });
      const draft = draftFromAnswer({
        examTitle: detail.exam.title,
        courseId: detail.exam.courseId,
        question,
        answer,
        questionIndex: index,
        submittedAt: detail.attempt.submittedAt ?? detail.attempt.startedAt,
        conceptIds,
      });
      return { courses, concepts, mistake: null, draft };
    }
  }
  const concept = params.conceptId ? concepts.find((c) => c.id === params.conceptId) : undefined;
  // A prefilled draft, e.g. from the Why am I stuck diagnosis.
  const prefill: Partial<MistakeInput> = {
    ...(params.problem ? { problem: params.problem } : {}),
    ...(params.cause ? { suspectedCause: params.cause } : {}),
    ...(params.errorType && (ERROR_TYPES as readonly string[]).includes(params.errorType) ? { errorType: params.errorType as ErrorType } : {}),
  };
  return { courses, concepts, mistake: null, draft: emptyDraft({ ...prefill, ...(concept ? { conceptIds: [concept.id], courseId: concept.courseId } : {}) }) };
}

function emptyDraft(over: Partial<MistakeInput> = {}): MistakeInput {
  // Called while loading the form, not during render.
  const now = Date.now();
  return {
    problem: '',
    attempt: '',
    incorrectStep: '',
    correctReasoning: '',
    suspectedCause: '',
    errorType: 'unclassified',
    courseId: null,
    conceptIds: [],
    sources: [],
    occurredAt: now,
    nextReviewAt: now + REASSESS_AFTER_DAYS * DAY_MS,
    ...over,
  };
}

export function MistakeFormScreen() {
  const params = useLocalSearchParams<Params>();
  const data = useQuery(() => load(params), [], [params.id, params.attemptId, params.questionId, params.conceptId, params.problem, params.errorType, params.cause]);
  if (data.loading) return null;
  if (!data.data || (params.id && !data.data.mistake)) {
    return (
      <FormSheet title="Mistake journal" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">{data.error ? data.error.message : 'This entry no longer exists.'}</Text>
      </FormSheet>
    );
  }
  const d = data.data;
  const start = d.mistake ?? d.draft;
  if (!start) return null;
  return <MistakeForm key={d.mistake?.id ?? 'new'} courses={d.courses} concepts={d.concepts} initial={d.mistake} start={start} />;
}

function MistakeForm({ courses, concepts, initial, start }: { courses: Course[]; concepts: Concept[]; initial: Mistake | null; start: MistakeInput }) {
  const [problem, setProblem] = useState(start.problem);
  const [attempt, setAttempt] = useState(start.attempt);
  const [incorrectStep, setIncorrectStep] = useState(start.incorrectStep);
  const [correctReasoning, setCorrectReasoning] = useState(start.correctReasoning);
  const [suspectedCause, setSuspectedCause] = useState(start.suspectedCause);
  const [errorType, setErrorType] = useState<ErrorType>(start.errorType);
  const [courseId, setCourseId] = useState<string | null>(start.courseId);
  const [conceptIds, setConceptIds] = useState<string[]>(start.conceptIds);
  const [sources, setSources] = useState(start.sources.join('\n'));
  const [occurredAt, setOccurredAt] = useState<number | null>(start.occurredAt);
  const [nextReviewAt, setNextReviewAt] = useState<number | null>(start.nextReviewAt);
  const [query, setQuery] = useState('');
  const [dirty, setDirty] = useState(!initial && !!start.problem);

  const touch = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
  };
  const toggleConcept = (id: string) => {
    setConceptIds((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
    setDirty(true);
  };

  const q = query.trim().toLowerCase();
  const candidates = concepts
    .filter((c) => conceptIds.includes(c.id) || (q ? c.name.toLowerCase().includes(q) : !courseId || c.courseId === courseId))
    .sort((a, b) => Number(conceptIds.includes(b.id)) - Number(conceptIds.includes(a.id)) || a.name.localeCompare(b.name))
    .slice(0, 30);

  const input: MistakeInput = {
    problem,
    attempt,
    incorrectStep,
    correctReasoning,
    suspectedCause,
    errorType,
    courseId,
    conceptIds,
    sources: sources.split('\n'),
    occurredAt: occurredAt ?? start.occurredAt,
    nextReviewAt,
    sourceKind: start.sourceKind ?? null,
    sourceId: start.sourceId ?? null,
  };

  const save = async () => {
    await mutate(['knowledge'], async () => {
      if (initial) await knowledgeRepo.updateMistake(db(), initial.id, input);
      else {
        await knowledgeRepo.createMistake(db(), input);
        showToast({ message: 'Mistake logged as suspected' });
      }
    });
  };

  return (
    <FormSheet
      title={initial ? 'Mistake' : 'Log a mistake'}
      saveLabel={initial ? 'Save' : 'Log mistake'}
      onSave={save}
      canSave={!!problem.trim()}
      dirty={dirty}
      onDelete={
        initial
          ? async () => {
              const ok = await confirm({
                title: 'Delete this entry?',
                message: 'The entry and its reassessment history are deleted. Evidence recorded from reassessments is kept with its concepts.',
                confirmLabel: 'Delete',
                destructive: true,
              });
              if (!ok) return false;
              await mutate(['knowledge'], () => knowledgeRepo.removeMistake(db(), initial.id));
              return true;
            }
          : undefined
      }
    >
      {initial ? <StatusPanel mistake={initial} /> : null}
      <TextField label="Original problem" required value={problem} onChangeText={touch(setProblem)} multiline placeholder="The question as it was asked" />
      <TextField label="Your attempt" value={attempt} onChangeText={touch(setAttempt)} multiline placeholder="What you wrote or answered" />
      <TextField label="Incorrect step" value={incorrectStep} onChangeText={touch(setIncorrectStep)} multiline placeholder="Where it went wrong" />
      <TextField label="Correct reasoning" value={correctReasoning} onChangeText={touch(setCorrectReasoning)} multiline placeholder="How it should go, and why" />
      <TextField label="Suspected cause" value={suspectedCause} onChangeText={touch(setSuspectedCause)} multiline placeholder="Your best guess; verify it later" />
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Error type" hint="Change it if it does not fit" />
        <FilterChips accessibilityLabel="Error type" value={errorType} onChange={touch(setErrorType)} options={ERROR_TYPES.map((t) => ({ value: t, label: ERROR_TYPE_LABELS[t] }))} />
      </View>
      {courses.length ? <CoursePicker courses={courses} value={courseId} allowNone onChange={touch(setCourseId)} /> : null}
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Concepts" hint="Reassessments count as evidence for these" />
        {concepts.length ? (
          <>
            <TextField label="Find a concept" value={query} onChangeText={setQuery} placeholder="Search" />
            <View style={styles.chips}>
              {candidates.map((c) => (
                <Chip
                  key={c.id}
                  role="checkbox"
                  label={c.name}
                  selected={conceptIds.includes(c.id)}
                  onPress={() => toggleConcept(c.id)}
                  leading={c.courseColor ? <Dot color={c.courseColor} /> : undefined}
                />
              ))}
            </View>
          </>
        ) : (
          <Text variant="caption" tone="muted">
            No concepts yet. Create them on the Knowledge screen to link this entry.
          </Text>
        )}
      </View>
      <TextField label="Sources" value={sources} onChangeText={touch(setSources)} multiline placeholder="One per line: exam, page, problem set" />
      <DateTimeField label="When" value={occurredAt} onChange={touch(setOccurredAt)} allowClear={false} />
      <DateTimeField label="Reassess from" value={nextReviewAt} onChange={touch(setNextReviewAt)} />
      <Text variant="caption" tone="muted">
        Reassess with a new problem on the same idea, without looking at this entry first. Repeating the same problem from memory does not resolve it.
      </Text>
    </FormSheet>
  );
}

const KINDS: EvidenceKind[] = ['procedure', 'explanation', 'transfer', 'recall', 'interpretation', 'modeling', 'strategy'];

/** Status actions and delayed reassessment for a saved entry. Changes save immediately. */
function StatusPanel({ mistake }: { mistake: Mistake }) {
  const { colors } = useTheme();
  const [status, setStatus] = useState<MistakeStatus>(mistake.status);
  const [reassessments, setReassessments] = useState(mistake.reassessments);
  const [kind, setKind] = useState<EvidenceKind>('procedure');
  const [result, setResult] = useState<'solved' | 'partly' | 'not'>('solved');
  const [independent, setIndependent] = useState<'yes' | 'no'>('yes');
  const [hints, setHints] = useState(0);
  const [confidence, setConfidence] = useState<'skip' | '1' | '2' | '3' | '4' | '5'>('skip');
  const [busy, setBusy] = useState(false);

  const change = async (next: MistakeStatus) => {
    if (await setMistakeStatus({ ...mistake, status }, next)) setStatus(next);
  };

  const record = async () => {
    setBusy(true);
    try {
      const at = Date.now();
      const outcome = { solved: 1, partly: 0.5, not: 0 }[result];
      const r = await mutate(['knowledge'], () =>
        knowledgeRepo.recordReassessment(db(), mistake.id, {
          outcome,
          independent: independent === 'yes',
          hintsUsed: hints,
          confidence: confidence === 'skip' ? null : Number(confidence),
          kind,
          at,
        }),
      );
      setReassessments((list) => [...list, { at, outcome, independent: independent === 'yes', hintsUsed: hints, confidence: confidence === 'skip' ? null : Number(confidence), evidenceIds: [] }]);
      showToast({ message: r.canResolve ? 'Recorded. This entry can now be marked resolved.' : 'Recorded as evidence.' });
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const labels: Record<MistakeStatus, string> = { suspected: 'Back to suspected', verified: 'Mark verified', rejected: 'Reject', resolved: 'Mark resolved' };
  const open = status === 'suspected' || status === 'verified';

  return (
    <View style={[styles.panel, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
      <View style={styles.statusRow}>
        <Badge label={MISTAKE_STATUS_LABELS[status]} tone={MISTAKE_TONES[status]} />
        <Text variant="caption" tone="muted" style={{ flex: 1 }}>
          {status === 'suspected'
            ? 'Cause and type are a first guess.'
            : status === 'verified'
              ? 'You confirmed the cause and type.'
              : status === 'rejected'
                ? 'Not a real mistake (for example a grading error).'
                : `Resolved${mistake.resolvedAt ? ` on ${format.dayMonth(mistake.resolvedAt)}` : ''} by a later independent success.`}
        </Text>
      </View>
      <View style={styles.chips}>
        {allowedTransitions(status).map((s) => (
          <Button key={s} label={labels[s]} size="sm" variant={s === 'resolved' ? 'primary' : 'secondary'} onPress={() => change(s)} />
        ))}
      </View>
      {open ? (
        <View style={{ gap: space[3] }}>
          <Text variant="label" tone="secondary">
            Record a reassessment
          </Text>
          <FilterChips accessibilityLabel="Kind of problem" value={kind} onChange={setKind} options={KINDS.map((k) => ({ value: k, label: EVIDENCE_KIND_LABELS[k] }))} />
          <SegmentedControl
            accessibilityLabel="Confidence before checking"
            value={confidence}
            onChange={setConfidence}
            options={[
              { value: 'skip', label: 'Confidence: skip' },
              { value: '1', label: '1' },
              { value: '2', label: '2' },
              { value: '3', label: '3' },
              { value: '4', label: '4' },
              { value: '5', label: '5' },
            ]}
          />
          <SegmentedControl
            accessibilityLabel="Result"
            value={result}
            onChange={setResult}
            options={[
              { value: 'solved', label: 'Correct' },
              { value: 'partly', label: 'Partly' },
              { value: 'not', label: 'Not correct' },
            ]}
          />
          <SegmentedControl
            accessibilityLabel="Worked on your own"
            value={independent}
            onChange={setIndependent}
            options={[
              { value: 'yes', label: 'On my own' },
              { value: 'no', label: 'With help' },
            ]}
          />
          <Stepper label="Hints used" value={hints} onChange={setHints} min={0} max={10} />
          <Button label="Record reassessment" size="sm" loading={busy} disabled={!mistake.conceptIds.length} onPress={record} />
          {!mistake.conceptIds.length ? (
            <Text variant="caption" tone="muted">
              Link a concept and save first: a reassessment is recorded as evidence on the linked concepts.
            </Text>
          ) : null}
        </View>
      ) : null}
      {reassessments.length ? (
        <View style={{ gap: space[1] }}>
          <Text variant="label" tone="secondary">
            Reassessments
          </Text>
          {reassessments.map((r, i) => (
            <Text key={`${r.at}-${i}`} variant="caption" tone="muted" tabular>
              {format.dayMonth(r.at)} · {r.outcome >= 0.8 ? 'Correct' : r.outcome > 0 ? 'Partly' : 'Not correct'}
              {r.independent ? '' : ' · with help'}
              {r.hintsUsed ? ` · ${r.hintsUsed} hints` : ''}
              {r.confidence != null ? ` · confidence ${r.confidence}/5` : ''}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  panel: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space[4], gap: space[3] },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
});
