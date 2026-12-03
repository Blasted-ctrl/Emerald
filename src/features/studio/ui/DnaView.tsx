import { useRouter } from 'expo-router';
import { Network, Plus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Text } from '@/components/ui';
import { db } from '@/database/client';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { KNOWLEDGE_TABLES, loadKnowledge } from '@/features/knowledge/queries';
import { useQuery } from '@/hooks/useQuery';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { mutate } from '@/stores/dataStore';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

import { diagnoseDna, STATUS_LABELS, type ConceptFacts, type DnaDiagnosis, type DnaStatus } from '../dna/diagnose';
import type { DnaContent } from '../validate/explore';
import { Block, Chip, PredictReveal, Rich } from './parts';
import { useArtifactState } from './useArtifactState';

type CheckState = { attempt: string; revealed: boolean; result: 'got' | 'partly' | 'missed' | null };
type DnaState = { checks: Record<string, CheckState> };

function parseDnaState(raw: unknown): DnaState {
  const checks: Record<string, CheckState> = {};
  const src = raw && typeof raw === 'object' ? (raw as { checks?: unknown }).checks : null;
  if (src && typeof src === 'object') {
    for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
      const c = v as Partial<CheckState> | null;
      if (!c || typeof c !== 'object') continue;
      checks[k] = {
        attempt: typeof c.attempt === 'string' ? c.attempt : '',
        revealed: !!c.revealed,
        result: c.result === 'got' || c.result === 'partly' || c.result === 'missed' ? c.result : null,
      };
    }
  }
  return { checks };
}

const OUTCOME = { got: 1, partly: 0.5, missed: 0 } as const;

export function DnaView({ artifactId, data, stored, courseId }: { artifactId: string; data: DnaContent; stored: unknown; courseId: string | null }) {
  const { colors } = useTheme();
  const router = useRouter();
  const { data: knowledge } = useQuery(() => loadKnowledge(db(), Date.now()), KNOWLEDGE_TABLES);
  const [state, setState] = useArtifactState<DnaState>(artifactId, () => parseDnaState(stored));
  const [adding, setAdding] = useState(false);

  const facts: ConceptFacts[] = useMemo(
    () =>
      (knowledge?.concepts ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        level: c.estimate.level,
        pKnown: c.estimate.pKnown,
        evidenceCount: c.estimate.evidenceCount,
        openMistakes: c.openMistakeCount,
      })),
    [knowledge],
  );
  const plan = useMemo(() => diagnoseDna(data, facts), [data, facts]);
  const unmatched = plan.items.filter((d) => !d.concept);

  const rate = async (d: DnaDiagnosis, result: 'got' | 'partly' | 'missed') => {
    const key = d.component.name;
    setState((s) => ({ checks: { ...s.checks, [key]: { ...(s.checks[key] ?? { attempt: '', revealed: true }), result } } }));
    if (!d.concept) return;
    const concept = d.concept;
    try {
      await mutate(['knowledge'], () =>
        knowledgeRepo.addEvidence(db(), {
          conceptId: concept.id,
          sourceKind: 'self_check',
          sourceId: artifactId,
          occurredAt: Date.now(),
          outcome: OUTCOME[result],
          independent: true,
          hintsUsed: 0,
          kind: 'recall',
          difficulty: null,
          confidence: null,
          delayDays: null,
          notes: `Concept DNA check (self-rated): ${d.component.check.slice(0, 200)}`,
        }),
      );
      showToast({ message: `Saved to ${concept.name} as a self-check` });
    } catch (e) {
      showError(e, 'The check could not be saved');
    }
  };

  const addMissing = async () => {
    const ok = await confirm({
      title: `Add ${unmatched.length} concept${unmatched.length === 1 ? '' : 's'} to Knowledge?`,
      message: 'Each component becomes a concept, and the dependencies between components are added as suggested prerequisites for you to accept or reject.',
      confirmLabel: 'Add',
    });
    if (!ok) return;
    setAdding(true);
    try {
      let edges = 0;
      await mutate(['knowledge'], async () => {
        const ids = new Map<string, string>();
        for (const d of plan.items) if (d.concept) ids.set(d.component.name, d.concept.id);
        for (const d of unmatched) {
          const id = await knowledgeRepo.createConcept(db(), { name: d.component.name, description: d.component.role, domain: '', courseId, topicId: null });
          ids.set(d.component.name, id);
        }
        for (const d of plan.items) {
          const to = ids.get(d.component.name);
          for (const dep of d.component.dependsOn) {
            const from = ids.get(dep);
            if (!from || !to) continue;
            try {
              await knowledgeRepo.addEdge(db(), {
                fromId: from,
                toId: to,
                type: 'prerequisite_of',
                explanation: `In the Concept DNA of ${data.concept}, ${d.component.name} builds on ${dep}.`,
                confidence: 0.6,
                origin: 'ai',
                status: 'suggested',
              });
              edges++;
            } catch {
              // Already connected, or it would make a loop: leave it out.
            }
          }
        }
      });
      showToast({ message: `Added ${unmatched.length} concept${unmatched.length === 1 ? '' : 's'} and ${edges} suggested connection${edges === 1 ? '' : 's'}` });
    } catch (e) {
      showError(e, 'Could not add the concepts');
    } finally {
      setAdding(false);
    }
  };

  const counts: Record<DnaStatus, number> = { solid: 0, partial: 0, review: 0, unassessed: 0 };
  for (const d of plan.items) counts[d.status]++;

  return (
    <View style={styles.stack}>
      <Block title={data.concept} detail={`${plan.items.length} components · ${counts.review} to review · ${counts.unassessed + counts.partial} to check · ${counts.solid} solid`}>
        {data.summary ? <Rich text={data.summary} /> : null}
        <Text variant="caption" tone="muted">
          What to review comes from your own evidence in Knowledge, not from the AI. Components without evidence are not assessed, which is not the same as weak.
        </Text>
        <View style={styles.row}>
          {data.conceptId ? <Button label="Open in Knowledge" icon={Network} size="sm" variant="ghost" onPress={() => router.push({ pathname: '/knowledge', params: { concept: data.conceptId! } })} /> : null}
          {unmatched.length && knowledge ? <Button label={`Add ${unmatched.length} to Knowledge`} icon={Plus} size="sm" loading={adding} onPress={addMissing} /> : null}
        </View>
      </Block>
      {plan.items.map((d) => {
        const check = state.checks[d.component.name];
        return (
          <Block key={d.component.name} title={d.component.name} detail={`${STATUS_LABELS[d.status]} · ${d.reason}`}>
            {d.component.role ? <Rich text={d.component.role} /> : null}
            {d.component.dependsOn.length ? (
              <Text variant="caption" tone="muted">
                Builds on {d.component.dependsOn.join(', ')}
              </Text>
            ) : null}
            {d.status !== 'solid' && d.component.check ? (
              <View style={[styles.check, { borderTopColor: colors.hairline }]}>
                <Text variant="label" tone="secondary">
                  Quick check
                </Text>
                <PredictReveal
                  question={d.component.check}
                  label="Your answer"
                  prediction={check?.attempt ?? ''}
                  revealed={!!check?.revealed}
                  onPredict={(attempt) => setState((s) => ({ checks: { ...s.checks, [d.component.name]: { ...(s.checks[d.component.name] ?? { revealed: false, result: null }), attempt } } }))}
                  onReveal={() => setState((s) => ({ checks: { ...s.checks, [d.component.name]: { ...(s.checks[d.component.name] ?? { attempt: '', result: null }), revealed: true } } }))}
                >
                  <Rich text={d.component.checkAnswer} />
                  {check?.result ? (
                    <Text variant="caption" tone="muted">
                      You marked this {check.result === 'got' ? 'as got it' : check.result === 'partly' ? 'as partly right' : 'as missed'}.
                    </Text>
                  ) : (
                    <View style={{ gap: space[2] }}>
                      <Text variant="caption" tone="muted">
                        {d.concept ? `How did it go? Your rating is saved to ${d.concept.name} as a self-check.` : 'How did it go?'}
                      </Text>
                      <View style={styles.row}>
                        <Chip label="Got it" onPress={() => rate(d, 'got')} />
                        <Chip label="Partly" onPress={() => rate(d, 'partly')} />
                        <Chip label="Missed it" onPress={() => rate(d, 'missed')} />
                      </View>
                    </View>
                  )}
                </PredictReveal>
              </View>
            ) : null}
          </Block>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space[4] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  check: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[3], gap: space[2] },
});
