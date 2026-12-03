import { useRouter } from 'expo-router';
import { Play, Shuffle, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Divider, PressableScale, Screen, SectionHeader, SegmentedControl, Text } from '@/components/ui';
import { db } from '@/database/client';
import { drillsRepo, type CategoryStats } from '@/database/repositories/drills';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { formatRatio, RatioBar } from '@/features/practice/components';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, space } from '@/theme/tokens';

import { categoriesFor, recognitionVsExecution } from './scoring';
import type { DrillKind } from './types';

const KIND_TEXT: Record<DrillKind, { title: string; body: string }> = {
  strategy: {
    title: 'Choose a method',
    body: 'Decide which method fits a problem without solving it, and say why. Tracked as strategy evidence, separately from carrying the method out.',
  },
  literacy: {
    title: 'Maths literacy',
    body: 'Notation, units, graphs, estimation and translating words into symbols. Checked on the device; no AI needed.',
  },
};

async function loadDrills() {
  const [strategy, literacy, concepts, evidence] = await Promise.all([
    drillsRepo.stats(db(), 'strategy'),
    drillsRepo.stats(db(), 'literacy'),
    knowledgeRepo.listConcepts(db()),
    knowledgeRepo.listEvidence(db()),
  ]);
  // Recognition versus execution, for concepts with any strategy evidence.
  const byConcept = new Map<string, typeof evidence>();
  for (const e of evidence) {
    const list = byConcept.get(e.conceptId) ?? [];
    list.push(e);
    byConcept.set(e.conceptId, list);
  }
  const names = new Map(concepts.map((c) => [c.id, c.name]));
  const splits = [...byConcept.entries()]
    .filter(([, list]) => list.some((e) => e.kind === 'strategy'))
    .map(([id, list]) => ({ id, name: names.get(id) ?? 'Concept', split: recognitionVsExecution(list) }))
    .sort((a, b) => b.split.recognition.count - a.split.recognition.count);
  return { stats: { strategy, literacy } as Record<DrillKind, CategoryStats[]>, splits };
}

export function DrillsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { twoColumns } = useLayout();
  const [kind, setKind] = useState<DrillKind>('strategy');
  const [gridWidth, setGridWidth] = useState(0);
  // Two equal columns that meet both content edges.
  const tileWidth = twoColumns && gridWidth ? (gridWidth - space[3]) / 2 : undefined;
  const { data } = useQuery(loadDrills, ['knowledge', 'practice']);
  const stats = new Map((data?.stats[kind] ?? []).map((s) => [s.category, s]));
  const categories = categoriesFor(kind);

  const start = (category?: string) => router.push({ pathname: '/drill-session', params: { drill: kind, ...(category ? { category } : {}) } });

  const clear = async () => {
    const ok = await confirm({
      title: `Clear ${KIND_TEXT[kind].title.toLowerCase()} history?`,
      message: 'Removes every attempt of this drill and the evidence it added to your concepts. This cannot be undone.',
      confirmLabel: 'Clear',
      destructive: true,
    });
    if (!ok) return;
    const n = await mutate(['knowledge', 'practice'], () => drillsRepo.clear(db(), kind));
    showToast({ message: n === 1 ? '1 attempt removed' : `${n} attempts removed` });
  };

  return (
    <Screen back title="Drills" subtitle="Short, offline practice on the skills around problem solving.">
      <View style={{ gap: space[5] }}>
        <SegmentedControl
          accessibilityLabel="Drill"
          options={[
            { value: 'strategy', label: KIND_TEXT.strategy.title },
            { value: 'literacy', label: KIND_TEXT.literacy.title },
          ]}
          value={kind}
          onChange={setKind}
        />
        <View style={styles.intro}>
          <Text tone="secondary" style={{ flex: 1, minWidth: 240 }}>
            {KIND_TEXT[kind].body}
          </Text>
          <Button label="Mixed session" variant="primary" icon={Shuffle} onPress={() => start()} />
        </View>
        <View style={[styles.grid, twoColumns && styles.gridWide]} onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}>
          {categories.map((c) => {
            const s = stats.get(c.id);
            return (
              <PressableScale key={c.id} accessibilityRole="button" accessibilityLabel={`${c.label}. Start`} onPress={() => start(c.id)} style={tileWidth ? { width: tileWidth } : undefined}>
                <Card style={{ flex: 1 }}>
                  <View style={styles.tileHead}>
                    <Text variant="bodyMedium" style={{ flex: 1 }}>
                      {c.label}
                    </Text>
                    <Play size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
                  </View>
                  <Text variant="small" tone="secondary" style={{ marginTop: space[1] }}>
                    {c.description}
                  </Text>
                  <View style={{ marginTop: space[3], gap: space[1] }}>
                    {s ? (
                      <>
                        <RatioBar ratio={s.recentMean ?? s.mean} />
                        <Text variant="mono" tone="muted" tabular>
                          {s.attempts} {s.attempts === 1 ? 'attempt' : 'attempts'} · {formatRatio(s.mean)}
                          {s.recentMean != null ? ` · recent ${formatRatio(s.recentMean)}` : ''}
                        </Text>
                      </>
                    ) : (
                      <Text variant="mono" tone="muted">
                        Not tried yet
                      </Text>
                    )}
                  </View>
                </Card>
              </PressableScale>
            );
          })}
        </View>
        {kind === 'strategy' ? (
          <Card>
            <SectionHeader title="Choosing versus doing" />
            <Text variant="small" tone="muted" style={{ marginBottom: space[3] }}>
              Choosing a method (strategy evidence) is tracked apart from carrying it out (procedure evidence from exams, cards and the tutor).
            </Text>
            {data?.splits.length ? (
              data.splits.slice(0, 8).map((s, i) => (
                <View key={s.id}>
                  {i ? <Divider /> : null}
                  <View style={styles.splitRow}>
                    <Text style={{ flex: 1 }} numberOfLines={1}>
                      {s.name}
                    </Text>
                    <Text variant="mono" tone="muted" tabular>
                      choose {formatRatio(s.split.recognition.mean)} ({s.split.recognition.count})
                    </Text>
                    <Text variant="mono" tone="muted" tabular>
                      do {formatRatio(s.split.execution.mean)} ({s.split.execution.count})
                    </Text>
                  </View>
                  {s.split.note ? (
                    <Text variant="small" tone="secondary" style={{ marginBottom: space[2] }}>
                      {s.split.note}
                    </Text>
                  ) : null}
                </View>
              ))
            ) : (
              <Text tone="muted">Link a drill session to a concept to compare choosing with doing.</Text>
            )}
          </Card>
        ) : null}
        <View style={{ flexDirection: 'row' }}>
          <Button label="Clear history" variant="ghost" icon={Trash2} onPress={() => clear().catch(showError)} />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: { flexDirection: 'row', alignItems: 'center', gap: space[4], flexWrap: 'wrap' },
  grid: { gap: space[3] },
  gridWide: { flexDirection: 'row', flexWrap: 'wrap' },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 44, flexWrap: 'wrap' },
});
