import { useRouter } from 'expo-router';
import { Sparkles, Target } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { EmptyState, IconButton, SectionHeader, SegmentedControl, Text } from '@/components/ui';
import { db } from '@/database/client';
import { practiceRepo } from '@/database/repositories/practice';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useAiConfigured } from '@/services/ai/connection';
import { space } from '@/theme/tokens';
import type { ID } from '@/types/models';
import { DAY_MS } from '@/utils/date';

import { formatRatio, RatioBar } from './components';
import { formatPoints } from './model';

type Range = 'all' | '30';

/** Accuracy per topic over graded answers, weakest first. */
export function WeakTopicsPanel({ courseId, limit = 8 }: { courseId?: ID; limit?: number }) {
  const router = useRouter();
  const aiReady = useAiConfigured();
  const [range, setRange] = useState<Range>('all');
  const hour = useNow(3_600_000);
  const since = range === '30' ? hour - 30 * DAY_MS : undefined;
  const { data, loading, error } = useQuery(
    () => practiceRepo.weakTopics(db(), { courseId, since }),
    ['practice', 'topics'],
    [courseId, since],
  );
  const topics = data?.slice(0, limit) ?? [];

  return (
    <View>
      <SectionHeader title="Weak topics" detail={data?.length ? String(data.length) : undefined} />
      <View style={{ marginBottom: space[4] }}>
        <SegmentedControl
          accessibilityLabel="Time range"
          value={range}
          onChange={setRange}
          options={[
            { value: 'all', label: 'All time' },
            { value: '30', label: 'Last 30 days' },
          ]}
        />
      </View>
      {loading ? null : error ? (
        <Text variant="small" tone="danger">
          Topics could not be loaded. {error.message}
        </Text>
      ) : topics.length ? (
        <View style={{ gap: space[4] }}>
          {topics.map((t) => (
            <View key={t.topic} style={styles.row}>
              <View
                style={{ flex: 1, gap: space[2] }}
                accessible
                accessibilityLabel={`${t.topic}: ${formatRatio(t.accuracy)} accuracy, ${t.correct} of ${t.answered} answers fully correct`}
              >
                <View style={styles.head}>
                  <Text variant="small" numberOfLines={1} style={{ flex: 1 }}>
                    {t.topic}
                  </Text>
                  <Text variant="mono" tabular tone="secondary">
                    {formatRatio(t.accuracy)}
                  </Text>
                </View>
                <RatioBar ratio={t.accuracy} />
                <Text variant="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                  {formatPoints(t.earned)}/{formatPoints(t.possible)} pts · {t.answered} answer{t.answered === 1 ? '' : 's'} · {t.correct} correct
                </Text>
              </View>
              {aiReady ? (
                <IconButton
                  icon={Sparkles}
                  label={`Generate practice on ${t.topic}`}
                  onPress={() =>
                    router.push({ pathname: '/exams/generate', params: { focus: t.topic, ...(courseId ? { courseId } : {}) } }, { withAnchor: true })
                  }
                />
              ) : null}
            </View>
          ))}
          <Text variant="caption" tone="muted">
            Points earned out of points possible on graded answers of submitted attempts.
          </Text>
        </View>
      ) : (
        <EmptyState
          compact
          icon={Target}
          title={range === '30' ? 'Nothing graded in the last 30 days' : 'No graded topics yet'}
          body="Give questions a topic. After you submit an attempt, your accuracy per topic appears here, weakest first."
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: space[3] },
});
