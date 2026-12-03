import { useRouter } from 'expo-router';
import {
  Activity,
  ArrowDownUp,
  AudioLines,
  AudioWaveform,
  Binary,
  ChartSpline,
  Check,
  CircuitBoard,
  Columns2,
  Combine,
  Compass,
  Cpu,
  Database,
  Filter,
  FlaskConical,
  Grid3x3,
  Hash,
  Layers,
  Link,
  ListTree,
  MemoryStick,
  Network,
  Orbit,
  Rows3,
  Search,
  Share2,
  Sigma,
  SlidersHorizontal,
  Spline,
  SquareTerminal,
  Table2,
  ToggleLeft,
  Trash2,
  Triangle,
  TrendingUp,
  Waves,
  Wind,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, EmptyState, IconButton, PressableScale, Screen, SectionHeader, Text } from '@/components/ui';
import { db } from '@/database/client';
import { labRepo, type PredictionRecord, type SavedExperiment } from '@/database/repositories/lab';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { confirm, showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconStroke, radius, space } from '@/theme/tokens';
import { format } from '@/utils/date';

import { CATALOGUE, catalogueEntry, entryForVisualization, GROUP_TITLES, type CatalogueEntry, type LabGroup } from './catalogue';
import { labMutate, useLabVersion } from './store';

const ICONS: Record<string, LucideIcon> = {
  'function-plot': ChartSpline,
  'parametric-plot': Spline,
  'polar-plot': Orbit,
  'vector-field': Wind,
  'phase-portrait': Compass,
  ode: TrendingUp,
  'matrix-2d': Grid3x3,
  'mass-spring-damper': Waves,
  'rc-circuit': Zap,
  'rl-circuit': Activity,
  'rlc-circuit': CircuitBoard,
  'truth-table': Binary,
  'sequential-logic': ToggleLeft,
  sorting: ArrowDownUp,
  searching: Search,
  'stack-queue': Rows3,
  'linked-list': Link,
  bst: Network,
  lru: Database,
  'fourier-series': AudioWaveform,
  'fourier-transform': AudioLines,
  taylor: Sigma,
  convolution: Combine,
  sampling: Activity,
  'op-amp': Triangle,
  'rc-filter': Filter,
  'rlc-filter': SlidersHorizontal,
  graph: Share2,
  'hash-table': Hash,
  recursion: ListTree,
  dp: Table2,
  pipeline: Layers,
  cache: Cpu,
  paging: MemoryStick,
  heap: Rows3,
};

const GROUPS: LabGroup[] = ['maths', 'engineering', 'cs', 'systems'];

type LabData = {
  saved: SavedExperiment[];
  recent: PredictionRecord[];
  stats: { total: number; correct: number; reasoned: number; explained: number; wrong: number };
};

async function loadLab(): Promise<LabData> {
  const d = db();
  const [saved, recent, stats] = await Promise.all([labRepo.listExperiments(d), labRepo.listPredictions(d, { limit: 4 }), labRepo.predictionStats(d)]);
  return { saved, recent, stats };
}

function labelOf(x: unknown): string {
  if (x && typeof x === 'object') {
    const o = x as { label?: unknown; value?: unknown };
    if (typeof o.label === 'string') return o.label;
    if (typeof o.value === 'string' || typeof o.value === 'number') return String(o.value);
  }
  return '-';
}

function predictionTitle(p: PredictionRecord): string {
  const title = p.params && typeof p.params === 'object' ? (p.params as { title?: unknown }).title : undefined;
  return typeof title === 'string' && title ? title : (catalogueEntry(p.kind)?.title ?? p.kind);
}

function savedEntry(s: SavedExperiment): CatalogueEntry | undefined {
  return s.valid ? entryForVisualization(s.viz) : catalogueEntry(s.kind);
}

export function LabScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { contentWidth, gutter } = useLayout();
  // The real width inside the screen's padding, measured once laid out.
  const [measured, setMeasured] = useState(0);
  const width = measured || contentWidth - gutter * 2;
  const version = useLabVersion((s) => s.version);
  const { data } = useQuery(loadLab, [], [version]);
  const [selected, setSelected] = useState<string[]>([]);

  const columns = width >= 900 ? 3 : width >= 560 ? 2 : 1;
  const cardWidth = Math.floor((width - space[3] * (columns - 1)) / columns);
  const saved = data?.saved ?? [];
  const selectedItems = selected.map((id) => saved.find((s) => s.id === id)).filter((s): s is SavedExperiment => s != null);
  const compareKind = selectedItems[0]?.kind;

  const toggleSelect = (s: SavedExperiment) => {
    setSelected((cur) => {
      if (cur.includes(s.id)) return cur.filter((id) => id !== s.id);
      const first = saved.find((x) => x.id === cur[0]);
      // Comparisons are between two runs of the same kind; picking another kind starts over.
      if (first && first.kind !== s.kind) return [s.id];
      return [...cur, s.id].slice(-2);
    });
  };

  const remove = async (s: SavedExperiment) => {
    const ok = await confirm({ title: `Delete "${s.title}"?`, message: 'The saved setup is removed. Your prediction history is kept.', confirmLabel: 'Delete', destructive: true });
    if (!ok) return;
    try {
      setSelected((cur) => cur.filter((id) => id !== s.id));
      await labMutate(() => labRepo.removeExperiment(db(), s.id));
    } catch (e) {
      showError(e, 'Could not delete the experiment');
    }
  };

  const stats = data?.stats;

  return (
    <Screen
      title="Lab"
      subtitle="Interactive models for maths, engineering and computer science. Predict first, then run."
      actions={<Button label="Code" icon={SquareTerminal} onPress={() => router.push('/lab/code')} accessibilityHint="Opens the code editor and sandbox" />}
    >
      <View style={{ gap: space[8] }} onLayout={(e) => setMeasured(e.nativeEvent.layout.width)}>
        {stats && stats.total > 0 ? (
          <View style={{ gap: space[3] }}>
            <SectionHeader title="Predictions" detail={`${stats.total}`} />
            <View style={[styles.statsRow, columns === 1 && { flexWrap: 'wrap' }]}>
              <Stat label="Made with a reason" value={`${stats.reasoned} of ${stats.total}`} accent />
              <Stat label="Matched the result" value={`${stats.correct} of ${stats.total}`} />
              <Stat label="Misses explained" value={stats.wrong ? `${stats.explained} of ${stats.wrong}` : '-'} />
            </View>
            {data!.recent.map((p) => (
              <View key={p.id} style={[styles.recent, { borderColor: colors.hairline }]}>
                <View style={[styles.mark, { borderColor: p.correct ? colors.primary : colors.hairlineStrong, backgroundColor: p.correct ? colors.accentSoft : colors.surface }]}>
                  {p.correct ? <Check size={12} color={colors.accent} strokeWidth={iconStroke} /> : <X size={12} color={colors.textMuted} strokeWidth={iconStroke} />}
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="small" numberOfLines={1}>
                    {predictionTitle(p)}
                    <Text variant="small" tone="muted">{`  ${format.dayMonth(p.createdAt)}`}</Text>
                  </Text>
                  <Text variant="mono" tone="secondary" style={{ fontSize: 12 }} numberOfLines={1}>
                    {`Predicted ${labelOf(p.prediction)}, got ${labelOf(p.outcome)}`}
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {p.reason}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {GROUPS.map((g) => {
          const items = CATALOGUE.filter((e) => e.group === g);
          return (
            <View key={g} style={{ gap: space[1] }}>
              <SectionHeader title={GROUP_TITLES[g]} detail={`${items.length}`} />
              <View style={styles.grid}>
                {items.map((e) => {
                  const Icon = ICONS[e.id] ?? FlaskConical;
                  return (
                    <PressableScale
                      key={e.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${e.title}. ${e.summary}`}
                      onPress={() => router.push({ pathname: '/lab/[id]', params: { id: e.id } })}
                      style={({ pressed }) => [
                        styles.entry,
                        { width: cardWidth, borderColor: colors.hairline, backgroundColor: pressed ? colors.pressed : colors.surface },
                      ]}
                    >
                      <View style={[styles.icon, { borderColor: colors.hairline, backgroundColor: colors.raised }]}>
                        <Icon size={18} color={colors.accent} strokeWidth={iconStroke} />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text variant="label">{e.title}</Text>
                        <Text variant="small" tone="secondary" numberOfLines={2}>
                          {e.summary}
                        </Text>
                      </View>
                    </PressableScale>
                  );
                })}
              </View>
            </View>
          );
        })}

        <View style={{ gap: space[1] }}>
          <SectionHeader
            title="Saved"
            detail={saved.length ? `${saved.length}` : undefined}
            action={
              selectedItems.length === 2 ? (
                <Button
                  label="Compare"
                  icon={Columns2}
                  variant="primary"
                  size="sm"
                  onPress={() => router.push({ pathname: '/lab/compare', params: { a: selectedItems[0]!.id, b: selectedItems[1]!.id } })}
                />
              ) : selectedItems.length === 1 ? (
                <Text variant="small" tone="muted">
                  Pick one more to compare
                </Text>
              ) : null
            }
          />
          {saved.length === 0 ? (
            <Card padded={false}>
              <EmptyState compact icon={FlaskConical} title="Nothing saved yet" body="Open an experiment, set it up and save it to come back to it or compare two runs." />
            </Card>
          ) : (
            <Card padded={false}>
              {saved.map((s, i) => {
                const entry = savedEntry(s);
                const Icon = (entry && ICONS[entry.id]) ?? FlaskConical;
                const isSelected = selected.includes(s.id);
                const comparable = !compareKind || compareKind === s.kind || isSelected;
                return (
                  <View key={s.id} style={[styles.savedRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline }]}>
                    <PressableScale
                      static
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${s.title}`}
                      disabled={!s.valid}
                      onPress={() => router.push({ pathname: '/lab/[id]', params: { id: entry?.id ?? s.kind, saved: s.id } })}
                      style={({ pressed }) => [styles.savedMain, { backgroundColor: pressed ? colors.pressed : 'transparent' }]}
                    >
                      <Icon size={18} color={colors.textSecondary} strokeWidth={iconStroke} />
                      <View style={{ flex: 1 }}>
                        <Text variant="body" numberOfLines={1}>
                          {s.title}
                        </Text>
                        <Text variant="small" tone={s.valid ? 'muted' : 'danger'} numberOfLines={1}>
                          {s.valid ? `${entry?.title ?? s.kind} · ${format.shortDate(s.updatedAt)}` : 'Failed validation; it will not be drawn'}
                        </Text>
                      </View>
                    </PressableScale>
                    <IconButton
                      icon={Columns2}
                      label={isSelected ? `Unselect ${s.title}` : `Select ${s.title} to compare`}
                      selected={isSelected}
                      tone={isSelected ? 'accent' : 'default'}
                      disabled={!s.valid || !comparable}
                      onPress={() => toggleSelect(s)}
                    />
                    <IconButton icon={Trash2} label={`Delete ${s.title}`} onPress={() => remove(s)} />
                  </View>
                );
              })}
            </Card>
          )}
        </View>
      </View>
    </Screen>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.stat, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
      <Text variant="mono" tabular tone={accent ? 'accent' : 'primary'} style={{ fontSize: 18 }}>
        {value}
      </Text>
      <Text variant="small" tone="secondary">
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  statsRow: { flexDirection: 'row', gap: space[3] },
  stat: { flexGrow: 1, flexBasis: 160, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[4], gap: space[1] },
  recent: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3], paddingVertical: space[2], borderBottomWidth: StyleSheet.hairlineWidth },
  mark: { width: 20, height: 20, borderRadius: radius.sm, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  entry: { flexDirection: 'row', gap: space[3], padding: space[4], minHeight: 88, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  icon: { width: 36, height: 36, borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  savedRow: { flexDirection: 'row', alignItems: 'center', paddingRight: space[2] },
  savedMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56, paddingHorizontal: space[4], paddingVertical: space[2] },
});
