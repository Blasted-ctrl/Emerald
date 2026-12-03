import { useRouter } from 'expo-router';
import { Check, Dna, Hammer, Languages, Lightbulb, Link2, Network, NotebookPen, Pencil, Plus, Trash2, X } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, CourseTab, IconButton, PressableScale, Text } from '@/components/ui';
import type { ConceptEdge } from '@/database/repositories/knowledge';
import { Badge, type BadgeTone } from '@/features/practice/components';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';
import type { ID } from '@/types/models';
import { format } from '@/utils/date';

import { clearEvidence, deleteEdge, deleteEvidence, setEdgeStatus } from './actions';
import { DetailSection, LevelLabel, LevelMeter, Stat } from './components';
import {
  calibrate,
  describeCalibration,
  EDGE_INVERSE_LABELS,
  EDGE_LABELS,
  ERROR_TYPE_LABELS,
  EVIDENCE_KIND_LABELS,
  MISTAKE_STATUS_LABELS,
  nextChallenge,
  SOURCE_LABELS,
  UNCERTAINTY_LABELS,
  type Evidence,
  type MistakeStatus,
} from './model';
import { prerequisitesOf, type KnowledgeData } from './queries';
import { formatPercent } from './style';

const EVIDENCE_PAGE = 25;

export const MISTAKE_TONES: Record<MistakeStatus, BadgeTone> = {
  suspected: 'neutral',
  verified: 'warning',
  rejected: 'neutral',
  resolved: 'positive',
};

/** Everything known about one concept: level and why, evidence, connections, mistakes, next step. */
export function ConceptDetail({
  data,
  conceptId,
  now,
  onSelect,
  onClose,
}: {
  data: KnowledgeData;
  conceptId: ID;
  now: number;
  onSelect: (id: ID) => void;
  onClose?: () => void;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const [showAllEvidence, setShowAllEvidence] = useState(false);
  const [showRejected, setShowRejected] = useState(false);
  const concept = data.byId.get(conceptId);
  if (!concept) {
    return (
      <Text variant="small" tone="muted">
        This concept no longer exists.
      </Text>
    );
  }
  const est = concept.estimate;
  const evidence = data.evidenceByConcept.get(concept.id) ?? [];
  const prerequisites = prerequisitesOf(data, concept.id).map((c) => ({ id: c.id, name: c.name, estimate: c.estimate }));
  const challenge = nextChallenge({ name: concept.name, estimate: est }, prerequisites, now);
  const calibration = describeCalibration(calibrate(evidence));
  const edges = data.edges.filter((e) => e.fromId === concept.id || e.toId === concept.id);
  const liveEdges = edges.filter((e) => e.status !== 'rejected');
  const rejected = edges.filter((e) => e.status === 'rejected');
  const mistakes = data.mistakes.filter((m) => m.conceptIds.includes(concept.id));
  const newestFirst = [...evidence].reverse();
  const shownEvidence = showAllEvidence ? newestFirst : newestFirst.slice(0, EVIDENCE_PAGE);
  const meta = [concept.courseName ?? 'No course', concept.topicName && concept.topicName !== concept.name ? `Topic: ${concept.topicName}` : null, concept.domain || null]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        {concept.courseColor ? <CourseTab color={concept.courseColor} height={40} /> : null}
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="heading" accessibilityRole="header" numberOfLines={3}>
            {concept.name}
          </Text>
          <Text variant="small" tone="muted" numberOfLines={2}>
            {meta}
          </Text>
        </View>
        <IconButton icon={Network} label={`Where ${concept.name} appears in your work`} onPress={() => router.push({ pathname: '/connections', params: { from: `concept:${concept.id}` } })} />
        <IconButton icon={Pencil} label={`Edit ${concept.name}`} onPress={() => router.push({ pathname: '/concept-form', params: { id: concept.id } })} />
        {onClose ? <IconButton icon={X} label="Close details" onPress={onClose} /> : null}
      </View>
      {concept.description ? (
        <Text variant="body" tone="secondary">
          {concept.description}
        </Text>
      ) : null}

      <View style={styles.studioRow}>
        {(
          [
            ['translator', 'Translate', Languages],
            ['dna', 'Concept DNA', Dna],
            ['project', 'Build it', Hammer],
          ] as const
        ).map(([kind, label, icon]) => (
          <Button
            key={kind}
            label={label}
            size="sm"
            variant="ghost"
            icon={icon}
            onPress={() => router.push({ pathname: '/tutor/studio/new', params: { kind, concept: concept.id } })}
          />
        ))}
      </View>

      <View style={[styles.levelCard, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
        <View style={styles.rowBetween}>
          <LevelLabel level={est.level} />
          <Text variant="caption" tone="muted">
            {UNCERTAINTY_LABELS[est.band]}
          </Text>
        </View>
        <LevelMeter level={est.level} />
        <Text variant="small">{est.reason}</Text>
        {est.missing ? (
          <Text variant="small" tone="muted">
            {est.missing}
          </Text>
        ) : null}
        <View style={styles.stats}>
          <Stat label="p(known)" value={est.pKnown == null ? 'No evidence yet' : formatPercent(est.pKnown)} tone={est.pKnown == null ? 'muted' : undefined} />
          <Stat label="Evidence" value={String(est.evidenceCount)} />
          <Stat label="Exposure" value={String(est.exposure)} />
          <Stat label="Last evidence" value={est.lastEvidenceAt ? format.dayMonth(est.lastEvidenceAt) : '–'} />
        </View>
      </View>

      <View style={[styles.challenge, { borderColor: colors.hairline }]}>
        <Lightbulb size={iconSize.md} color={colors.accent} strokeWidth={iconStroke} />
        <View style={{ flex: 1, gap: space[2] }}>
          <Text variant="label" tone="secondary">
            Next challenge
          </Text>
          <Text variant="small">{challenge.text}</Text>
          {challenge.type === 'evidence' && challenge.notBefore ? (
            <Text variant="caption" tone="muted">
              From {format.dayMonth(challenge.notBefore)}
            </Text>
          ) : null}
          {challenge.type === 'prerequisite' ? (
            <Button label="Open prerequisite" size="sm" variant="ghost" icon={Link2} onPress={() => onSelect(challenge.conceptId)} style={{ marginLeft: -space[3] }} />
          ) : (
            <Button
              label="Log a result"
              size="sm"
              variant="ghost"
              icon={Plus}
              onPress={() => router.push({ pathname: '/evidence-form', params: { conceptId: concept.id, kind: challenge.kind } })}
              style={{ marginLeft: -space[3] }}
            />
          )}
        </View>
      </View>

      <DetailSection
        title="Connections"
        detail={liveEdges.length ? String(liveEdges.length) : undefined}
        action={<Button label="Add" size="sm" icon={Plus} onPress={() => router.push({ pathname: '/concept-edge-form', params: { from: concept.id } })} />}
      >
        {liveEdges.length ? (
          liveEdges.map((e) => <EdgeRow key={e.id} edge={e} data={data} conceptId={concept.id} onSelect={onSelect} />)
        ) : (
          <Text variant="small" tone="muted">
            No connections yet. Each connection needs a type and an explanation of how the two concepts relate.
          </Text>
        )}
        {rejected.length ? (
          <>
            <Button
              label={showRejected ? 'Hide rejected' : `Show rejected (${rejected.length})`}
              size="sm"
              variant="ghost"
              onPress={() => setShowRejected((v) => !v)}
              style={{ marginLeft: -space[3] }}
            />
            {showRejected ? rejected.map((e) => <EdgeRow key={e.id} edge={e} data={data} conceptId={concept.id} onSelect={onSelect} />) : null}
          </>
        ) : null}
      </DetailSection>

      <DetailSection
        title="Evidence"
        detail={evidence.length ? String(evidence.length) : undefined}
        action={
          <View style={styles.actions}>
            {evidence.length ? <IconButton icon={Trash2} label={`Delete all evidence for ${concept.name}`} tone="danger" onPress={() => clearEvidence(concept, evidence.length)} /> : null}
            <Button label="Log" size="sm" icon={Plus} onPress={() => router.push({ pathname: '/evidence-form', params: { conceptId: concept.id } })} />
          </View>
        }
      >
        {evidence.length ? (
          <View style={{ gap: space[1] }}>
            {shownEvidence.map((e) => (
              <EvidenceRow key={e.id} evidence={e} />
            ))}
            {newestFirst.length > EVIDENCE_PAGE ? (
              <Button
                label={showAllEvidence ? 'Show recent only' : `Show all ${newestFirst.length}`}
                size="sm"
                variant="ghost"
                onPress={() => setShowAllEvidence((v) => !v)}
                style={{ marginLeft: -space[3] }}
              />
            ) : null}
          </View>
        ) : (
          <Text variant="small" tone="muted">
            No evidence yet. Reviews of cards and graded exam answers on this topic are added automatically; self-checks can be logged here.
          </Text>
        )}
      </DetailSection>

      <DetailSection
        title="Mistakes"
        detail={mistakes.length ? String(mistakes.length) : undefined}
        action={<Button label="Log" size="sm" icon={NotebookPen} onPress={() => router.push({ pathname: '/mistake-form', params: { conceptId: concept.id } })} />}
      >
        {mistakes.length ? (
          mistakes.map((m) => (
            <PressableScale
              key={m.id}
              accessibilityRole="button"
              accessibilityLabel={`Mistake: ${m.problem.slice(0, 80)}, ${MISTAKE_STATUS_LABELS[m.status]}`}
              onPress={() => router.push({ pathname: '/mistake-form', params: { id: m.id } })}
              style={[styles.listRow, { borderColor: colors.hairline }]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="small" numberOfLines={2}>
                  {m.problem}
                </Text>
                <Text variant="caption" tone="muted">
                  {format.dayMonth(m.occurredAt)} · {ERROR_TYPE_LABELS[m.errorType]}
                </Text>
              </View>
              <Badge label={MISTAKE_STATUS_LABELS[m.status]} tone={MISTAKE_TONES[m.status]} />
            </PressableScale>
          ))
        ) : (
          <Text variant="small" tone="muted">
            No mistakes logged for this concept.
          </Text>
        )}
      </DetailSection>

      <DetailSection title="Confidence and help">
        {calibration.map((line) => (
          <Text key={line} variant="small" tone="secondary">
            {line}
          </Text>
        ))}
      </DetailSection>
    </View>
  );
}

function EdgeRow({ edge, data, conceptId, onSelect }: { edge: ConceptEdge; data: KnowledgeData; conceptId: ID; onSelect: (id: ID) => void }) {
  const router = useRouter();
  const { colors } = useTheme();
  const outgoing = edge.fromId === conceptId;
  const otherId = outgoing ? edge.toId : edge.fromId;
  const other = data.byId.get(otherId);
  const self = data.byId.get(conceptId);
  const label = outgoing ? EDGE_LABELS[edge.type] : EDGE_INVERSE_LABELS[edge.type];
  const statusTone: BadgeTone = edge.status === 'accepted' ? 'neutral' : edge.status === 'suggested' ? 'accent' : 'neutral';
  return (
    <View style={[styles.edge, { borderColor: colors.hairline, opacity: edge.status === 'rejected' ? 0.6 : 1 }]}>
      <PressableScale accessibilityRole="button" accessibilityLabel={`${label} ${other?.name ?? 'a deleted concept'}. Open it.`} onPress={() => onSelect(otherId)} style={styles.edgeHead}>
        <Text variant="caption" tone="muted">
          {label}
        </Text>
        <Text variant="bodyMedium" numberOfLines={2}>
          {other?.name ?? 'Deleted concept'}
        </Text>
      </PressableScale>
      <Text variant="small" tone="secondary">
        {edge.explanation}
      </Text>
      {edge.evidence ? (
        <Text variant="caption" tone="muted">
          Evidence: {edge.evidence}
        </Text>
      ) : null}
      {edge.references.length ? (
        <Text variant="caption" tone="muted">
          References: {edge.references.join('; ')}
        </Text>
      ) : null}
      <View style={styles.rowBetween}>
        <View style={styles.badges}>
          <Badge label={edge.status === 'accepted' ? 'Accepted' : edge.status === 'suggested' ? 'Suggested' : 'Rejected'} tone={statusTone} />
          <Text variant="caption" tone="muted" tabular>
            Confidence {formatPercent(edge.confidence)} · {edge.origin === 'user' ? 'Added by you' : edge.origin === 'ai' ? 'Suggested by AI' : 'From course structure'}
          </Text>
        </View>
        <View style={styles.actions}>
          {edge.status !== 'accepted' ? <IconButton icon={Check} label="Accept connection" tone="accent" onPress={() => setEdgeStatus(edge, 'accepted')} /> : null}
          {edge.status !== 'rejected' ? <IconButton icon={X} label="Reject connection" onPress={() => setEdgeStatus(edge, 'rejected')} /> : null}
          <IconButton icon={Pencil} label="Edit connection" onPress={() => router.push({ pathname: '/concept-edge-form', params: { id: edge.id } })} />
          <IconButton icon={Trash2} label="Delete connection" tone="danger" onPress={() => deleteEdge(edge, { from: outgoing ? (self?.name ?? '') : (other?.name ?? ''), to: outgoing ? (other?.name ?? '') : (self?.name ?? '') })} />
        </View>
      </View>
    </View>
  );
}

function EvidenceRow({ evidence: e }: { evidence: Evidence }) {
  const { colors } = useTheme();
  const flags = [
    !e.independent ? 'with help' : null,
    e.hintsUsed ? `${e.hintsUsed} ${e.hintsUsed === 1 ? 'hint' : 'hints'}` : null,
    e.confidence != null ? `confidence ${e.confidence}/5` : null,
    e.delayDays != null && e.delayDays >= 1 ? `after ${Math.round(e.delayDays)} d` : null,
  ].filter(Boolean);
  return (
    <View style={[styles.evidence, { borderColor: colors.hairline }]}>
      <View style={{ width: 64 }}>
        <Text variant="caption" tone="muted" tabular>
          {format.dayMonth(e.occurredAt)}
        </Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="small" numberOfLines={1}>
          {EVIDENCE_KIND_LABELS[e.kind]} · {SOURCE_LABELS[e.sourceKind]}
        </Text>
        {flags.length || e.notes ? (
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {[flags.join(', '), e.notes].filter(Boolean).join(' · ')}
          </Text>
        ) : null}
      </View>
      <Text variant="bodyMedium" tabular style={{ minWidth: 44, textAlign: 'right' }}>
        {formatPercent(e.outcome)}
      </Text>
      <IconButton icon={Trash2} label="Delete this evidence" size={36} onPress={() => deleteEvidence(e)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: space[5] },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  studioRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1], marginLeft: -space[3], marginVertical: -space[2] },
  levelCard: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space[4], gap: space[3] },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2], flexWrap: 'wrap' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space[4], marginTop: space[1] },
  challenge: { flexDirection: 'row', gap: space[3], borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: space[4] },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  badges: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap', flexShrink: 1 },
  edge: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[3], gap: space[2] },
  edgeHead: { gap: 2, minHeight: 44, justifyContent: 'center' },
  evidence: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 52, paddingVertical: space[2], borderBottomWidth: StyleSheet.hairlineWidth },
});
