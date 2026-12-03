import { Columns2 } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Card, EmptyState, Screen, Text } from '@/components/ui';
import { db } from '@/database/client';
import { labRepo, type SavedExperiment } from '@/database/repositories/lab';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { format } from '@/utils/date';

import { entryForVisualization } from './catalogue';
import { ExperimentView } from './ExperimentView';
import type { Visualization } from './schema';
import { compareSummaries, summarizeVisualization } from './summary';

type Valid = Extract<SavedExperiment, { valid: true }>;

const ignore = () => {};

/** Two saved runs of the same kind: their settings and results in one table, and both canvases. */
export function CompareScreen({ a, b }: { a: string; b: string }) {
  const { data, loading } = useQuery(async () => Promise.all([labRepo.getExperiment(db(), a), labRepo.getExperiment(db(), b)]), [], [a, b]);
  if (loading) return <Screen title="Compare" back>{null}</Screen>;
  const [ea, eb] = data ?? [null, null];
  if (!ea || !eb || !ea.valid || !eb.valid) {
    return (
      <Screen title="Compare" back>
        <EmptyState icon={Columns2} title="These experiments cannot be compared" body="One of them is missing or failed validation." />
      </Screen>
    );
  }
  if (ea.kind !== eb.kind) {
    return (
      <Screen title="Compare" back>
        <EmptyState icon={Columns2} title="Different kinds of experiment" body="Pick two saved runs of the same experiment." />
      </Screen>
    );
  }
  return <Comparison a={ea} b={eb} />;
}

function Comparison({ a, b }: { a: Valid; b: Valid }) {
  const { colors } = useTheme();
  const { contentWidth } = useLayout();
  const sideBySide = contentWidth >= 700;
  const rows = compareSummaries(summarizeVisualization(a.viz), summarizeVisualization(b.viz));
  const differing = rows.filter((r) => r.differs).length;

  return (
    <Screen title="Compare" eyebrow={entryForVisualization(a.viz)?.title ?? 'Lab'} subtitle={`${differing} of ${rows.length} values differ`} back>
      <View style={{ gap: space[6] }}>
        <Card padded={false}>
          <View style={[styles.row, { borderBottomColor: colors.hairline, borderBottomWidth: StyleSheet.hairlineWidth }]}>
            <Text variant="label" tone="secondary" style={styles.labelCol}>
              Value
            </Text>
            <Text variant="label" style={styles.valueCol} numberOfLines={1}>
              {a.title}
            </Text>
            <Text variant="label" style={styles.valueCol} numberOfLines={1}>
              {b.title}
            </Text>
          </View>
          {rows.map((r, i) => (
            <View
              key={r.label}
              style={[styles.row, i > 0 && { borderTopColor: colors.hairline, borderTopWidth: StyleSheet.hairlineWidth }, r.differs && { backgroundColor: colors.accentSoft }]}
              accessibilityLabel={`${r.label}: ${r.a} and ${r.b}${r.differs ? ', different' : ''}`}
            >
              <Text variant="small" tone="secondary" style={styles.labelCol}>
                {r.label}
              </Text>
              <Text variant="mono" tabular tone={r.differs ? 'accent' : 'primary'} style={[styles.valueCol, styles.mono]}>
                {r.a}
              </Text>
              <Text variant="mono" tabular tone={r.differs ? 'accent' : 'primary'} style={[styles.valueCol, styles.mono]}>
                {r.b}
              </Text>
            </View>
          ))}
        </Card>
        <View style={{ flexDirection: sideBySide ? 'row' : 'column', gap: space[4] }}>
          <Pane title={a.title} updatedAt={a.updatedAt} viz={a.viz} />
          <Pane title={b.title} updatedAt={b.updatedAt} viz={b.viz} />
        </View>
      </View>
    </Screen>
  );
}

function Pane({ title, updatedAt, viz }: { title: string; updatedAt: number; viz: Visualization }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.pane, { borderColor: colors.hairline }]}>
      <View style={styles.paneHead}>
        <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
          {title}
        </Text>
        <Text variant="small" tone="muted">
          {format.shortDate(updatedAt)}
        </Text>
      </View>
      <ExperimentView viz={viz} onChange={ignore} compact />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 40, paddingHorizontal: space[4], paddingVertical: space[2] },
  labelCol: { flex: 1.2 },
  valueCol: { flex: 1 },
  mono: { fontSize: 13 },
  pane: { flex: 1, gap: space[3], borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[3] },
  paneHead: { flexDirection: 'row', alignItems: 'baseline', gap: space[2] },
});
