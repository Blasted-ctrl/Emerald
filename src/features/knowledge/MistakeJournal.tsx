import { useRouter } from 'expo-router';
import { NotebookPen, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, CourseTab, EmptyState, PressableScale, Text } from '@/components/ui';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { Badge } from '@/features/practice/components';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';
import { format } from '@/utils/date';

import { MISTAKE_TONES } from './ConceptDetail';
import { filterMistakes, type MistakeFilter } from './listing';
import { ERROR_TYPE_LABELS, MISTAKE_STATUS_LABELS } from './model';
import type { KnowledgeData } from './queries';

type Filter = MistakeFilter;

export function MistakeJournal({ data, now }: { data: KnowledgeData; now: number }) {
  const router = useRouter();
  const { colors } = useTheme();
  const [filter, setFilter] = useState<Filter>('open');
  const list = filterMistakes(data.mistakes, filter, now);
  const count = (f: Filter) => filterMistakes(data.mistakes, f, now).length;

  return (
    <View style={{ gap: space[5] }}>
      <View style={styles.head}>
        <Text variant="small" tone="secondary" style={{ flex: 1, minWidth: 240 }}>
          A mistake is resolved by a later, independent success on a new problem, not by re-reading the solution. Cause and type start as suspected until you verify them.
        </Text>
        <Button label="Log mistake" variant="primary" icon={Plus} onPress={() => router.push('/mistake-form')} />
      </View>
      <FilterChips
        accessibilityLabel="Show mistakes"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'open', label: 'Open', count: count('open') },
          { value: 'due', label: 'Due for reassessment', count: count('due') },
          { value: 'suspected', label: 'Suspected', count: count('suspected') },
          { value: 'verified', label: 'Verified', count: count('verified') },
          { value: 'resolved', label: 'Resolved', count: count('resolved') },
          { value: 'rejected', label: 'Rejected', count: count('rejected') },
          { value: 'all', label: 'All', count: data.mistakes.length },
        ]}
      />
      {list.length === 0 ? (
        <EmptyState
          icon={NotebookPen}
          title={data.mistakes.length ? 'Nothing in this view' : 'No mistakes logged'}
          body={
            data.mistakes.length
              ? 'Try another filter.'
              : 'Log a mistake from an exam result (Log mistake under a question) or from scratch, then reassess it a week later.'
          }
          compact
        />
      ) : (
        <View>
          {list.map((m) => {
            const names = m.conceptIds.map((id) => data.byId.get(id)?.name).filter(Boolean);
            const due = m.nextReviewAt != null && m.nextReviewAt <= now && (m.status === 'suspected' || m.status === 'verified');
            return (
              <PressableScale
                key={m.id}
                static
                accessibilityRole="button"
                accessibilityLabel={`${m.problem.slice(0, 100)}. ${MISTAKE_STATUS_LABELS[m.status]}.`}
                onPress={() => router.push({ pathname: '/mistake-form', params: { id: m.id } })}
                style={[styles.row, { borderColor: colors.hairline }]}
              >
                {m.courseColor ? <CourseTab color={m.courseColor} height={36} /> : null}
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyMedium" numberOfLines={2}>
                    {m.problem}
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {[format.dayMonth(m.occurredAt), ERROR_TYPE_LABELS[m.errorType], names.length ? names.join(', ') : 'No concept linked'].join(' · ')}
                  </Text>
                  {m.nextReviewAt != null && (m.status === 'suspected' || m.status === 'verified') ? (
                    <Text variant="caption" tone={due ? 'accent' : 'muted'}>
                      {due ? 'Reassessment due' : `Reassess from ${format.dayMonth(m.nextReviewAt)}`}
                    </Text>
                  ) : null}
                </View>
                <Badge label={MISTAKE_STATUS_LABELS[m.status]} tone={MISTAKE_TONES[m.status]} />
              </PressableScale>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space[4], flexWrap: 'wrap' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 60, paddingVertical: space[3], borderBottomWidth: StyleSheet.hairlineWidth },
});
