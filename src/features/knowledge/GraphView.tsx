import { SlidersHorizontal } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';

import { Button, PressableScale, Text } from '@/components/ui';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { ID } from '@/types/models';

import { LevelSwatch } from './components';
import { GraphCanvas, type GraphEdge, type GraphNode } from './GraphCanvas';
import { EDGE_LABELS, EDGE_TYPES, LEVEL_LABELS, LEVELS, layoutGraph, type EdgeType, type Level } from './model';
import type { KnowledgeData } from './queries';
import { EDGE_STYLES, edgeColor } from './style';

type CourseFilter = 'all' | 'none' | ID;

/** Graph of concepts with filters by course, level and connection type, and a legend. */
export function GraphView({
  data,
  selectedId,
  onSelect,
  compact,
}: {
  data: KnowledgeData;
  selectedId: ID | null;
  onSelect: (id: ID | null) => void;
  compact: boolean;
}) {
  const { colors } = useTheme();
  const [course, setCourse] = useState<CourseFilter>('all');
  const [level, setLevel] = useState<'all' | Level>('all');
  const [hidden, setHidden] = useState<readonly EdgeType[]>([]);
  const [showSuggested, setShowSuggested] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const liveEdges = data.edges.filter((e) => e.status !== 'rejected');
  // Positions depend on every concept and connection, not on filters, so nodes stay put while filtering.
  const layout = useMemo(
    () =>
      layoutGraph(
        data.concepts.map((c) => ({ id: c.id, group: c.courseId })),
        data.edges.filter((e) => e.status !== 'rejected').map((e) => ({ from: e.fromId, to: e.toId })),
      ),
    [data.concepts, data.edges],
  );

  const visible = data.concepts.filter(
    (c) => (course === 'all' || (course === 'none' ? c.courseId == null : c.courseId === course)) && (level === 'all' || c.estimate.level === level),
  );
  const visibleIds = new Set(visible.map((c) => c.id));
  const nodes: GraphNode[] = visible.map((c) => ({
    id: c.id,
    label: c.name,
    level: c.estimate.level,
    uncertainty: c.estimate.uncertainty,
    hasEvidence: c.estimate.evidenceCount > 0,
    position: layout.positions.get(c.id) ?? { x: 0, y: 0 },
  }));
  const edges: GraphEdge[] = liveEdges
    .filter((e) => visibleIds.has(e.fromId) && visibleIds.has(e.toId) && !hidden.includes(e.type) && (showSuggested || e.status === 'accepted'))
    .map((e) => ({
      id: e.id,
      type: e.type,
      suggested: e.status === 'suggested',
      from: layout.positions.get(e.fromId)!,
      to: layout.positions.get(e.toId)!,
    }));

  const courseIds = new Set(data.concepts.map((c) => c.courseId));
  const courseOptions = [
    { value: 'all' as CourseFilter, label: 'All courses', count: data.concepts.length },
    ...data.courses
      .filter((c) => courseIds.has(c.id))
      .map((c) => ({ value: c.id as CourseFilter, label: c.code || c.name, color: c.color, count: data.concepts.filter((k) => k.courseId === c.id).length })),
    ...(courseIds.has(null) ? [{ value: 'none' as CourseFilter, label: 'No course', count: data.concepts.filter((k) => k.courseId == null).length }] : []),
  ];
  const levelCounts = new Map<Level, number>();
  for (const c of data.concepts) levelCounts.set(c.estimate.level, (levelCounts.get(c.estimate.level) ?? 0) + 1);
  const typesInUse = EDGE_TYPES.filter((t) => liveEdges.some((e) => e.type === t));
  const toggleType = (t: EdgeType) => setHidden((h) => (h.includes(t) ? h.filter((x) => x !== t) : [...h, t]));
  const showFilters = !compact || filtersOpen;

  return (
    <View style={styles.root}>
      {compact ? (
        <Button
          label={filtersOpen ? 'Hide filters and legend' : 'Filters and legend'}
          size="sm"
          variant="ghost"
          icon={SlidersHorizontal}
          onPress={() => setFiltersOpen((v) => !v)}
          style={{ marginLeft: -space[3] }}
        />
      ) : null}
      {showFilters ? (
        <View style={{ gap: space[3] }}>
          {courseOptions.length > 2 ? <FilterChips accessibilityLabel="Course" value={course} onChange={setCourse} options={courseOptions} /> : null}
          <FilterChips
            accessibilityLabel="Level"
            value={level}
            onChange={setLevel}
            options={[
              { value: 'all', label: 'All levels' },
              ...LEVELS.filter((l) => levelCounts.get(l)).map((l) => ({ value: l, label: LEVEL_LABELS[l], count: levelCounts.get(l) })),
            ]}
          />
        </View>
      ) : null}

      <View style={styles.canvas}>
        <GraphCanvas
          nodes={nodes}
          edges={edges}
          size={{ width: layout.width, height: layout.height }}
          selectedId={selectedId}
          onSelect={onSelect}
          accessibilityLabel={`Knowledge graph with ${nodes.length} concepts and ${edges.length} connections. Drag to pan, pinch to zoom, tap a concept for details. The list view shows the same information as text.`}
        />
        {nodes.length === 0 ? (
          <View style={styles.overlay} pointerEvents="none">
            <Text variant="small" tone="muted">
              No concepts match these filters.
            </Text>
          </View>
        ) : null}
      </View>

      {showFilters ? (
        <View style={styles.legend}>
          <View style={styles.legendGroup} accessible accessibilityLabel="Level colours from Unexplored to Mastered">
            {LEVELS.map((l) => (
              <View key={l} style={styles.legendItem}>
                <LevelSwatch level={l} />
                <Text variant="caption" tone="secondary">
                  {LEVEL_LABELS[l]}
                </Text>
              </View>
            ))}
          </View>
          <Text variant="caption" tone="muted">
            Ring: solid when the estimate is firm, faint when it is uncertain. No ring: no evidence yet.
          </Text>
          {typesInUse.length ? (
            <View style={styles.legendGroup}>
              {typesInUse.map((t) => {
                const st = EDGE_STYLES[t];
                const on = !hidden.includes(t);
                return (
                  <PressableScale
                    key={t}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={`Show ${EDGE_LABELS[t].toLowerCase()} connections`}
                    onPress={() => toggleType(t)}
                    style={[styles.typeToggle, { borderColor: on ? colors.hairlineStrong : colors.hairline, opacity: on ? 1 : 0.5 }]}
                  >
                    <Svg width={28} height={10}>
                      <Line x1={1} y1={5} x2={27} y2={5} stroke={edgeColor(st.tone, colors)} strokeWidth={st.width + 0.5} strokeDasharray={st.dash} strokeLinecap="round" />
                    </Svg>
                    <Text variant="caption" tone={on ? 'secondary' : 'muted'}>
                      {EDGE_LABELS[t]}
                    </Text>
                  </PressableScale>
                );
              })}
              {liveEdges.some((e) => e.status === 'suggested') ? (
                <PressableScale
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: showSuggested }}
                  accessibilityLabel="Show suggested connections"
                  onPress={() => setShowSuggested((v) => !v)}
                  style={[styles.typeToggle, { borderColor: showSuggested ? colors.hairlineStrong : colors.hairline, opacity: showSuggested ? 1 : 0.5 }]}
                >
                  <Text variant="caption" tone="secondary">
                    Suggested (faint)
                  </Text>
                </PressableScale>
              ) : null}
            </View>
          ) : (
            <Text variant="caption" tone="muted">
              No connections yet. Open a concept and add one with a type and an explanation.
            </Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, gap: space[3] },
  canvas: { flex: 1, minHeight: 320 },
  overlay: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  legend: { gap: space[2] },
  legendGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3], alignItems: 'center' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  typeToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: 44,
    paddingHorizontal: space[2],
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
