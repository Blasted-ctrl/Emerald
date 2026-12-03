import { DatabaseZap, Download, ListTree, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, CourseTab, SectionHeader, Text } from '@/components/ui';
import { space } from '@/theme/tokens';

import { backfillEvidence, clearEvidence, createConceptsFromTopics, exportLearningData } from './actions';
import { LevelLabel } from './components';
import {
  BKT_PRIORS,
  describeCalibration,
  LEVELS,
  MASTERED_MIN_P,
  MAX_HELP_SHARE,
  PROFICIENT_MIN_P,
  RECENCY_DAYS,
  RETENTION_DAYS,
  SUCCESS_THRESHOLD,
  type Level,
} from './model';
import type { KnowledgeData } from './queries';

const pct = (n: number) => `${Math.round(n * 100)}%`;

const LEVEL_RULES: Record<Level, string> = {
  unexplored: 'No evidence and nothing linked. This is not a low score: nothing is known yet.',
  introduced: 'Cards or assignments are linked, or attempts were made without success yet. Exposure is not knowing.',
  recognized: 'A successful recall, or a success that needed help or hints.',
  understood: 'A successful explanation, interpretation or model.',
  applied: 'An independent, hint-free success on a procedure, strategy or transfer problem.',
  proficient: `Independent successes in at least two kinds of evidence, help in at most ${pct(MAX_HELP_SHARE)} of attempts, and p(known) of at least ${pct(PROFICIENT_MIN_P)}.`,
  mastered: `Proficient, plus an independent transfer success and an independent success at least ${RETENTION_DAYS} days after the previous attempt, and p(known) of at least ${pct(MASTERED_MIN_P)}.`,
};

export function DataPanel({ data }: { data: KnowledgeData }) {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, task: () => Promise<void>) => {
    setBusy(key);
    try {
      await task();
    } finally {
      setBusy(null);
    }
  };
  const overall = describeCalibration(data.calibration);

  return (
    <View style={styles.root}>
      <Card style={styles.card}>
        <SectionHeader title="Concepts from course topics" />
        {data.pendingTopics.length ? (
          data.pendingTopics.map((p) => (
            <View key={p.courseId} style={styles.row}>
              <CourseTab color={p.courseColor} height={24} />
              <View style={{ flex: 1, minWidth: 160 }}>
                <Text variant="body" numberOfLines={1}>
                  {p.courseName}
                </Text>
                <Text variant="caption" tone="muted" tabular>
                  {p.count} {p.count === 1 ? 'topic' : 'topics'} without a concept
                </Text>
              </View>
              <Button
                label="Create concepts from course topics"
                size="sm"
                icon={ListTree}
                loading={busy === p.courseId}
                onPress={() => run(p.courseId, () => createConceptsFromTopics(p.courseId, p.courseName))}
              />
            </View>
          ))
        ) : (
          <Text variant="small" tone="muted">
            Every topic of your active courses already has a concept. Add topics on a course page, or add concepts by hand.
          </Text>
        )}
      </Card>

      <Card style={styles.card}>
        <SectionHeader title="Evidence from past activity" />
        <Text variant="small" tone="secondary">
          New flashcard reviews and graded practice answers are recorded as evidence when their topic matches a concept. This reads your earlier reviews and answers
          the same way, for concepts added later. Running it again does not add duplicates.
        </Text>
        <Button label="Derive evidence from past activity" icon={DatabaseZap} loading={busy === 'backfill'} onPress={() => run('backfill', backfillEvidence)} />
      </Card>

      <Card style={styles.card}>
        <SectionHeader title="Your learning data" detail={`${data.evidenceTotal} evidence records`} />
        <Text variant="small" tone="secondary">
          The export holds concepts, connections, every evidence record, the mistake journal, and the current estimates in a separate section. Estimates are always
          recomputed from evidence, so deleting evidence removes its effect completely.
        </Text>
        <View style={styles.buttons}>
          <Button label="Export as JSON" icon={Download} loading={busy === 'export'} onPress={() => run('export', exportLearningData)} />
          <Button label="Delete all evidence" icon={Trash2} variant="danger" disabled={!data.evidenceTotal} onPress={() => clearEvidence(null, data.evidenceTotal)} />
        </View>
      </Card>

      <Card style={styles.card}>
        <SectionHeader title="Confidence and help, all concepts" />
        {overall.map((line) => (
          <Text key={line} variant="small" tone="secondary">
            {line}
          </Text>
        ))}
        <Text variant="caption" tone="muted">
          A description of your ratings and results, not an assessment of you.
        </Text>
      </Card>

      <Card style={styles.card}>
        <SectionHeader title="How estimates work" />
        <Text variant="small" tone="secondary">
          p(known) comes from Bayesian Knowledge Tracing per concept with fixed priors: start {pct(BKT_PRIORS.pL0)}, learn per attempt {pct(BKT_PRIORS.pT)}, guess{' '}
          {pct(BKT_PRIORS.pG)}, slip {pct(BKT_PRIORS.pS)}. Hints and help make a correct answer count for less; harder items make a wrong answer count for less. A
          result of at least {pct(SUCCESS_THRESHOLD)} counts as a success.
        </Text>
        <Text variant="small" tone="secondary">
          Uncertainty shrinks with consistent evidence and grows again as evidence ages (evidence loses weight over about {RECENCY_DAYS} days). In the graph, a solid
          ring means a firmer estimate and a faint ring a less certain one.
        </Text>
        <View style={{ gap: space[3], marginTop: space[2] }}>
          {LEVELS.map((l) => (
            <View key={l} style={styles.rule}>
              <View style={{ width: 132 }}>
                <LevelLabel level={l} />
              </View>
              <Text variant="small" tone="secondary" style={{ flex: 1 }}>
                {LEVEL_RULES[l]}
              </Text>
            </View>
          ))}
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: space[5] },
  card: { gap: space[3] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 48, flexWrap: 'wrap' },
  buttons: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },
  rule: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
});
