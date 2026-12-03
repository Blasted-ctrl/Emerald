import { StyleSheet, View } from 'react-native';

import { CourseTab, PressableScale, SegmentedControl, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { ID } from '@/types/models';
import { format } from '@/utils/date';

import { LevelLabel } from './components';
import { groupByCourse, sortConcepts, type ConceptSort } from './listing';
import { LEVEL_LABELS } from './model';
import type { ConceptView } from './queries';
import { formatPercent } from './style';

const SORTS: { value: ConceptSort; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'level', label: 'Level' },
  { value: 'p', label: 'p(known)' },
  { value: 'evidence', label: 'Evidence' },
  { value: 'recent', label: 'Recent' },
];

export function ConceptList({
  concepts,
  sort,
  onSort,
  selectedId,
  onSelect,
  compact,
}: {
  concepts: readonly ConceptView[];
  sort: ConceptSort;
  onSort: (s: ConceptSort) => void;
  selectedId: ID | null;
  onSelect: (id: ID) => void;
  /** Hide the wide-only columns. */
  compact: boolean;
}) {
  const { colors } = useTheme();
  const groups = groupByCourse(sortConcepts(concepts, sort));
  return (
    <View style={{ gap: space[5] }}>
      <SegmentedControl accessibilityLabel="Sort concepts by" value={sort} onChange={onSort} options={SORTS} />
      {!compact ? (
        <View style={[styles.row, styles.headRow, { borderColor: colors.hairline }]}>
          <Text variant="caption" tone="muted" style={styles.name}>
            Concept
          </Text>
          <Text variant="caption" tone="muted" style={styles.level}>
            Level
          </Text>
          <Text variant="caption" tone="muted" style={styles.num}>
            p(known)
          </Text>
          <Text variant="caption" tone="muted" style={styles.num}>
            Evidence
          </Text>
          <Text variant="caption" tone="muted" style={styles.date}>
            Last evidence
          </Text>
        </View>
      ) : null}
      {groups.map((g) => (
        <View key={g.key} style={{ gap: space[1] }}>
          <View style={styles.groupHead}>
            {g.color ? <CourseTab color={g.color} height={16} /> : null}
            <Text variant="label" tone="secondary" accessibilityRole="header">
              {g.title}
            </Text>
            <Text variant="mono" tone="muted" tabular>
              {g.items.length}
            </Text>
          </View>
          {g.items.map((c) => {
            const e = c.estimate;
            const selected = c.id === selectedId;
            return (
              <PressableScale
                key={c.id}
                static
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${c.name}. ${LEVEL_LABELS[e.level]}. ${e.pKnown == null ? 'No evidence yet' : `p(known) ${formatPercent(e.pKnown)} from ${e.evidenceCount} records`}.`}
                onPress={() => onSelect(c.id)}
                style={[styles.row, { borderColor: colors.hairline, backgroundColor: selected ? colors.accentSoft : 'transparent' }]}
              >
                <View style={styles.name}>
                  <Text variant="bodyMedium" numberOfLines={1}>
                    {c.name}
                  </Text>
                  {compact ? (
                    <Text variant="caption" tone="muted" tabular numberOfLines={1}>
                      {e.pKnown == null ? 'No evidence yet' : `${formatPercent(e.pKnown)} · ${e.evidenceCount} records`}
                      {c.openMistakeCount ? ` · ${c.openMistakeCount} open ${c.openMistakeCount === 1 ? 'mistake' : 'mistakes'}` : ''}
                    </Text>
                  ) : c.openMistakeCount ? (
                    <Text variant="caption" tone="muted" tabular>
                      {c.openMistakeCount} open {c.openMistakeCount === 1 ? 'mistake' : 'mistakes'}
                    </Text>
                  ) : null}
                </View>
                <View style={compact ? undefined : styles.level}>
                  <LevelLabel level={e.level} />
                </View>
                {!compact ? (
                  <>
                    <Text variant="body" tabular tone={e.pKnown == null ? 'muted' : 'primary'} style={styles.num}>
                      {formatPercent(e.pKnown)}
                    </Text>
                    <Text variant="body" tabular style={styles.num}>
                      {e.evidenceCount}
                    </Text>
                    <Text variant="small" tone="secondary" tabular style={styles.date}>
                      {e.lastEvidenceAt ? format.dayMonth(e.lastEvidenceAt) : '–'}
                    </Text>
                  </>
                ) : null}
              </PressableScale>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 52,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headRow: { minHeight: 32 },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 32 },
  name: { flex: 1, gap: 2 },
  level: { width: 128 },
  num: { width: 72, textAlign: 'right' },
  date: { width: 96, textAlign: 'right' },
});
