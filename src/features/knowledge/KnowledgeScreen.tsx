import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft, ListTree, Network, Plus } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, EmptyState, Screen, TabStrip, Text } from '@/components/ui';
import { db } from '@/database/client';
import { useLayout } from '@/hooks/useLayout';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { ID } from '@/types/models';

import { createConceptsFromTopics } from './actions';
import { ConceptDetail } from './ConceptDetail';
import { ConceptList } from './ConceptList';
import { DataPanel } from './DataPanel';
import { GraphView } from './GraphView';
import { filterMistakes, type ConceptSort } from './listing';
import { MistakeJournal } from './MistakeJournal';
import { KNOWLEDGE_TABLES, loadKnowledge, type KnowledgeData } from './queries';

type Tab = 'graph' | 'list' | 'mistakes' | 'data';
const TABS: readonly Tab[] = ['graph', 'list', 'mistakes', 'data'];

const SIDE_PANEL_MIN = 360;
const SIDE_PANEL_MAX = 440;

export function KnowledgeScreen() {
  const params = useLocalSearchParams<{ concept?: string; view?: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { contentWidth, twoColumns, gutter } = useLayout();
  const [tab, setTab] = useState<Tab>(TABS.includes(params.view as Tab) ? (params.view as Tab) : 'graph');
  const [selectedId, setSelectedId] = useState<ID | null>(params.concept ?? null);
  const [sort, setSort] = useState<ConceptSort>('name');
  // A new ?concept= (from search) selects that concept, even when the screen is already open.
  const [lastParam, setLastParam] = useState(params.concept);
  if (params.concept !== lastParam) {
    setLastParam(params.concept);
    if (params.concept) {
      setSelectedId(params.concept);
      if (tab !== 'graph' && tab !== 'list') setTab('list');
    }
  }

  const hour = useNow(3_600_000);
  const { data, error, loading } = useQuery(() => loadKnowledge(db(), hour), KNOWLEDGE_TABLES, [hour]);

  const sideWidth = Math.min(SIDE_PANEL_MAX, Math.max(SIDE_PANEL_MIN, Math.round(contentWidth * 0.36)));
  const selected = selectedId && data?.byId.has(selectedId) ? selectedId : null;
  const due = data ? filterMistakes(data.mistakes, 'due', hour).length : 0;

  const scroll = (children: ReactNode, style?: object) => (
    <ScrollView style={styles.fill} contentContainerStyle={[{ paddingBottom: insets.bottom + space[12] }, style]} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );

  const detail = (d: KnowledgeData, id: ID, closable: boolean) => (
    <ConceptDetail data={d} conceptId={id} now={hour} onSelect={setSelectedId} onClose={closable ? () => setSelectedId(null) : undefined} />
  );

  /** Wide: main pane plus a detail panel. Narrow: the detail replaces the main pane while open. */
  const withDetail = (d: KnowledgeData, main: ReactNode, mainScrolls: boolean) => {
    if (twoColumns) {
      return (
        <View style={styles.split}>
          <View style={styles.fill}>{mainScrolls ? scroll(main) : main}</View>
          <View style={[styles.side, { width: sideWidth, borderColor: colors.hairline, backgroundColor: colors.surface }]}>
            {selected ? (
              scroll(detail(d, selected, true), { padding: space[5] })
            ) : (
              <View style={styles.sideEmpty}>
                <Text variant="bodyMedium">Select a concept</Text>
                <Text variant="small" tone="secondary">
                  Its level and the reason for it, the evidence behind it, its connections, mistakes and a suggested next step appear here.
                </Text>
              </View>
            )}
          </View>
        </View>
      );
    }
    if (selected) {
      return scroll(
        <View style={{ gap: space[4] }}>
          <Button label={tab === 'graph' ? 'Back to graph' : 'Back to list'} size="sm" variant="ghost" icon={ChevronLeft} onPress={() => setSelectedId(null)} style={{ marginLeft: -space[3] }} />
          {detail(d, selected, false)}
        </View>,
      );
    }
    return mainScrolls ? scroll(main) : main;
  };

  let body: ReactNode = null;
  if (loading) body = null;
  else if (error || !data) {
    body = (
      <Text variant="small" tone="danger">
        Learning data could not be loaded. {error?.message}
      </Text>
    );
  } else if (data.concepts.length === 0 && (tab === 'graph' || tab === 'list')) {
    body = scroll(<FirstRun data={data} />);
  } else if (tab === 'graph') {
    body = withDetail(data, <GraphView data={data} selectedId={selected} onSelect={setSelectedId} compact={!twoColumns} />, false);
  } else if (tab === 'list') {
    body = withDetail(data, <ConceptList concepts={data.concepts} sort={sort} onSort={setSort} selectedId={selected} onSelect={setSelectedId} compact={!twoColumns} />, true);
  } else if (tab === 'mistakes') {
    body = scroll(<MistakeJournal data={data} now={hour} />);
  } else {
    body = scroll(<DataPanel data={data} />);
  }

  return (
    <Screen
      title="Knowledge"
      subtitle={data?.concepts.length ? `${data.concepts.length} concepts · ${data.evidenceTotal} evidence records` : undefined}
      scroll={false}
      actions={<Button label="Add concept" variant="primary" icon={Plus} onPress={() => router.push('/concept-form')} />}
      toolbar={
        <TabStrip
          tabs={[
            { value: 'graph', label: 'Graph' },
            { value: 'list', label: 'List', count: data?.concepts.length },
            { value: 'mistakes', label: 'Mistake journal', count: due || undefined },
            { value: 'data', label: 'Learning data' },
          ]}
          value={tab}
          onChange={setTab}
        />
      }
      contentStyle={{ paddingBottom: tab === 'graph' && !selected ? Math.max(insets.bottom, gutter) : 0 }}
    >
      {body}
    </Screen>
  );
}

function FirstRun({ data }: { data: KnowledgeData }) {
  const router = useRouter();
  const first = data.pendingTopics[0];
  return (
    <View style={{ gap: space[4] }}>
      <EmptyState
        icon={Network}
        title="No concepts yet"
        body="Concepts are what Emerald tracks your learning on. Create them from your course topics, or add them by hand. Card reviews and practice answers on a matching topic then count as evidence."
        action={
          <View style={styles.firstActions}>
            {first ? (
              <Button
                label={`Create concepts from ${first.courseName} topics`}
                variant="primary"
                icon={ListTree}
                onPress={() => createConceptsFromTopics(first.courseId, first.courseName)}
              />
            ) : null}
            <Button label="Add concept" icon={Plus} onPress={() => router.push('/concept-form')} />
          </View>
        }
      />
      {data.pendingTopics.length > 1 ? (
        <Text variant="small" tone="muted" align="center">
          {data.pendingTopics.length - 1} more {data.pendingTopics.length === 2 ? 'course has' : 'courses have'} topics without concepts. See Learning data.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  split: { flex: 1, flexDirection: 'row', gap: space[5] },
  side: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', marginBottom: space[4] },
  sideEmpty: { padding: space[6], gap: space[2] },
  firstActions: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap', justifyContent: 'center' },
});
