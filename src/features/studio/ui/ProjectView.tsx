import { Check, CircleCheck, Lightbulb, Lock } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { mutate } from '@/stores/dataStore';
import { showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconStroke, space } from '@/theme/tokens';

import {
  completeProject,
  confirmMilestone,
  milestoneStatus,
  parseProjectState,
  projectEvidence,
  projectProgress,
  revealHint,
  setReflection,
  submitTest,
  type ProjectState,
} from '../projects/progress';
import type { ProjectContent, ProjectTest } from '../validate/explore';
import { ConceptLink, LabLink } from './ExploreViews';
import { Block, Bullets, Rich } from './parts';
import { useArtifactState } from './useArtifactState';

export function ProjectView({ artifactId, data, stored }: { artifactId: string; data: ProjectContent; stored: unknown }) {
  const [state, setState] = useArtifactState<ProjectState>(artifactId, () => parseProjectState(stored, data));
  const progress = projectProgress(data, state);
  const [recording, setRecording] = useState(false);

  const record = async () => {
    const evidence = projectEvidence(data, state);
    if (!evidence || !data.conceptId || state.evidenceId) return;
    setRecording(true);
    try {
      const conceptId = data.conceptId;
      const id = await mutate(['knowledge'], () =>
        knowledgeRepo.addEvidence(db(), {
          conceptId,
          sourceKind: 'self_check',
          sourceId: artifactId,
          occurredAt: state.completedAt ?? Date.now(),
          outcome: evidence.outcome,
          independent: evidence.independent,
          hintsUsed: evidence.hintsUsed,
          kind: 'procedure',
          difficulty: null,
          confidence: null,
          delayDays: null,
          notes: `Build it project: ${data.title}`,
        }),
      );
      setState((s) => ({ ...s, evidenceId: id }));
      showToast({ message: 'Recorded in Knowledge' });
    } catch (e) {
      showError(e, 'Could not record the project');
    } finally {
      setRecording(false);
    }
  };

  return (
    <View style={styles.stack}>
      <Block title="The project" detail={[data.language, `${progress.done} of ${progress.total} milestones`, progress.hintsUsed ? `${progress.hintsUsed} hint${progress.hintsUsed === 1 ? '' : 's'} used` : null].filter(Boolean).join(' · ')}>
        <Rich text={data.summary} />
        {data.objectives.length ? (
          <>
            <Text variant="label" tone="secondary">
              Objectives
            </Text>
            <Bullets items={data.objectives} />
          </>
        ) : null}
        {data.prerequisites.length ? (
          <>
            <Text variant="label" tone="secondary">
              You need
            </Text>
            <Bullets items={data.prerequisites} />
          </>
        ) : null}
        {data.constraints.length ? (
          <>
            <Text variant="label" tone="secondary">
              Constraints
            </Text>
            <Bullets items={data.constraints} />
          </>
        ) : null}
        <View style={styles.row}>
          <LabLink id={data.labExperimentId} label="See it" />
          <ConceptLink id={data.conceptId} name="Linked concept" />
        </View>
      </Block>

      {data.milestones.map((m, i) => {
        const status = milestoneStatus(data, state, i);
        return <MilestoneCard key={i} index={i} project={data} state={state} setState={setState} status={status} milestone={m} />;
      })}

      {progress.allMilestonesDone ? (
        <Block title="Reflection" detail={state.completedAt ? 'Completed' : 'Answer these to finish the project.'}>
          {data.reflection.map((q, i) => (
            <TextField
              key={i}
              label={q}
              value={state.reflection[i] ?? ''}
              onChangeText={(t) => setState((s) => setReflection(s, i, t))}
              multiline
              editable={state.completedAt == null}
              style={{ minHeight: 64 }}
            />
          ))}
          {state.completedAt == null ? (
            <Button label="Complete project" icon={CircleCheck} variant="primary" disabled={!progress.canComplete} onPress={() => setState((s) => completeProject(data, s, Date.now()))} />
          ) : data.conceptId ? (
            state.evidenceId ? (
              <Text variant="small" tone="secondary">
                Recorded in Knowledge as evidence for the linked concept.
              </Text>
            ) : (
              <View style={{ gap: space[2] }}>
                <Text variant="small" tone="secondary">
                  {progress.valueChecks ? `${progress.firstTry} of ${progress.valueChecks} checks passed first time` : 'No value checks'}
                  {progress.hintsUsed ? `, ${progress.hintsUsed} hint${progress.hintsUsed === 1 ? '' : 's'} used.` : ', no hints.'}
                </Text>
                <Button label="Record in Knowledge" loading={recording} onPress={record} />
              </View>
            )
          ) : null}
          {data.extensions.length && state.completedAt != null ? (
            <>
              <Text variant="label" tone="secondary">
                Going further
              </Text>
              <Bullets items={data.extensions} />
            </>
          ) : null}
        </Block>
      ) : null}
    </View>
  );
}

function MilestoneCard({
  index,
  project,
  state,
  setState,
  status,
  milestone: m,
}: {
  index: number;
  project: ProjectContent;
  state: ProjectState;
  setState: (next: (prev: ProjectState) => ProjectState) => void;
  status: 'locked' | 'active' | 'done';
  milestone: ProjectContent['milestones'][number];
}) {
  const { colors } = useTheme();
  const s = state.milestones[index]!;
  const Icon = status === 'done' ? CircleCheck : status === 'locked' ? Lock : null;
  const title = `${index + 1}. ${m.title}`;
  if (status === 'locked') {
    return (
      <View style={[styles.locked, { borderColor: colors.hairline }]}>
        {Icon ? <Icon size={16} color={colors.textMuted} strokeWidth={iconStroke} /> : null}
        <Text variant="label" tone="muted" style={{ flex: 1 }}>
          {title}
        </Text>
        <Text variant="caption" tone="muted">
          Opens after the previous milestone
        </Text>
      </View>
    );
  }
  return (
    <Block title={title} detail={status === 'done' ? 'Done' : m.goal} action={Icon ? <Icon size={18} color={colors.accent} strokeWidth={iconStroke} /> : null}>
      {status === 'done' && m.goal ? <Rich size="sm" text={m.goal} /> : null}
      <Rich text={m.instructions} />
      {m.hints.slice(0, s.hints).map((h, i) => (
        <View key={i} style={[styles.hint, { borderLeftColor: colors.hairlineStrong }]}>
          <Text variant="caption" tone="muted">
            Hint {i + 1}
          </Text>
          <Rich size="sm" text={h} />
        </View>
      ))}
      {status === 'active' && s.hints < m.hints.length ? (
        <Button
          label={`Show hint ${s.hints + 1} of ${m.hints.length}`}
          icon={Lightbulb}
          size="sm"
          variant="ghost"
          onPress={() => setState((st) => revealHint(project, st, index))}
        />
      ) : null}
      {m.tests.length ? (
        <View style={{ gap: space[3] }}>
          <Text variant="label" tone="secondary">
            Checks
          </Text>
          {m.tests.map((t, j) => (
            <TestRow
              key={j}
              test={t}
              result={s.results[j]}
              disabled={status !== 'active'}
              onSubmit={(answer) => {
                const r = submitTest(project, state, index, j, answer);
                setState(() => r.state);
                return r.outcome.message;
              }}
            />
          ))}
        </View>
      ) : status === 'active' ? (
        <Button label="Mark milestone done" icon={Check} size="sm" onPress={() => setState((st) => confirmMilestone(project, st, index, true))} />
      ) : null}
    </Block>
  );
}

function TestRow({
  test,
  result,
  disabled,
  onSubmit,
}: {
  test: ProjectTest;
  result: ProjectState['milestones'][number]['results'][number] | undefined;
  disabled: boolean;
  onSubmit: (answer: string) => string;
}) {
  const { colors } = useTheme();
  const [answer, setAnswer] = useState(result?.answer ?? '');
  const [message, setMessage] = useState<string | null>(null);
  const passed = !!result?.passed;
  return (
    <View style={[styles.test, { borderColor: colors.hairline }]}>
      <Rich size="sm" text={test.description} />
      {test.input ? <Rich size="sm" text={`**Run with:** ${test.input}`} /> : null}
      {passed ? (
        <View style={styles.row}>
          <CircleCheck size={16} color={colors.accent} strokeWidth={iconStroke} />
          <Text variant="small" tone="secondary">
            Passed{test.kind !== 'check' ? ` with ${result!.answer}` : ''}
            {result!.attempts > 1 ? ` after ${result!.attempts} tries` : ''}
          </Text>
        </View>
      ) : test.kind === 'check' ? (
        <Button label="It works" icon={Check} size="sm" disabled={disabled} onPress={() => setMessage(onSubmit('yes'))} />
      ) : (
        <View style={{ gap: space[2] }}>
          <TextField
            label={test.kind === 'numeric' ? 'Your program printed' : 'Your output'}
            value={answer}
            onChangeText={setAnswer}
            editable={!disabled}
            keyboardType={test.kind === 'numeric' ? 'numbers-and-punctuation' : 'default'}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Button label="Check" size="sm" disabled={disabled || !answer.trim()} onPress={() => setMessage(onSubmit(answer))} />
          {message ? (
            <Text variant="caption" tone={message.startsWith('Matches') ? 'secondary' : 'warning'} accessibilityLiveRegion="polite">
              {message}
            </Text>
          ) : result ? (
            <Text variant="caption" tone="muted">
              {result.attempts} attempt{result.attempts === 1 ? '' : 's'} so far
            </Text>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space[4] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], alignItems: 'center' },
  locked: { flexDirection: 'row', alignItems: 'center', gap: space[2], borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: space[4], borderStyle: 'dashed' },
  hint: { borderLeftWidth: 2, paddingLeft: space[3], gap: 2 },
  test: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: space[3], gap: space[2] },
});
