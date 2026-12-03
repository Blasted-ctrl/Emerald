import { useRouter } from 'expo-router';
import { ClipboardCheck, Plus, Sparkles } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Divider, EmptyState, PressableScale, SectionHeader, Text } from '@/components/ui';
import { db } from '@/database/client';
import { practiceRepo, type PracticeExamSummary } from '@/database/repositories/practice';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';
import type { ID } from '@/types/models';

import { Badge, formatRatio, useRatioColor } from './components';
import { examMeta } from './ExamCard';
import { OpenAttempts } from './OpenAttempts';
import { WeakTopicsPanel } from './WeakTopicsPanel';

/** Practice exams of one course with its weak topics, for the course workspace. */
export function CoursePractice({ courseId }: { courseId: ID }) {
  const router = useRouter();
  const { twoColumns } = useLayout();
  const { data, error, reload } = useQuery(() => practiceRepo.list(db(), { courseId }), ['practice', 'courses'], [courseId]);

  return (
    <View style={[styles.columns, !twoColumns && styles.stack]}>
      <View style={[styles.main, { gap: space[4] }]}>
        <View style={styles.actions}>
          <Button
            label="New exam"
            icon={Plus}
            variant="primary"
            onPress={() => router.push({ pathname: '/exams/edit', params: { courseId } }, { withAnchor: true })}
          />
          <Button
            label="Generate with AI"
            icon={Sparkles}
            onPress={() => router.push({ pathname: '/exams/generate', params: { courseId } }, { withAnchor: true })}
          />
        </View>
        <OpenAttempts courseId={courseId} />
        <Card>
          <SectionHeader title="Practice exams" detail={data?.length ? String(data.length) : undefined} />
          {error ? (
            <EmptyState compact icon={ClipboardCheck} title="Exams could not be loaded" body={error.message} action={<Button label="Try again" size="sm" onPress={reload} />} />
          ) : !data ? null : data.length ? (
            data.map((e, i) => (
              <View key={e.id}>
                {i > 0 ? <Divider /> : null}
                <ExamRow exam={e} onPress={() => router.push(`/exams/${e.id}`, { withAnchor: true })} />
              </View>
            ))
          ) : (
            <EmptyState compact icon={ClipboardCheck} title="No practice exams for this course" body="Exams you create or generate here are filed under this course." />
          )}
        </Card>
      </View>
      <Card style={styles.side}>
        <WeakTopicsPanel courseId={courseId} limit={6} />
      </Card>
    </View>
  );
}

function ExamRow({ exam: e, onPress }: { exam: PracticeExamSummary; onPress: () => void }) {
  const { colors } = useTheme();
  const color = useRatioColor(e.lastRatio);
  return (
    <PressableScale
      static
      accessibilityRole="button"
      accessibilityLabel={`${e.title}, ${examMeta(e)}, ${e.attemptCount ? `last score ${formatRatio(e.lastRatio)}` : 'not attempted'}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.raised }]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyMedium" numberOfLines={1}>
          {e.title}
        </Text>
        <Text variant="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
          {examMeta(e)} · {e.attemptCount} attempt{e.attemptCount === 1 ? '' : 's'}
        </Text>
      </View>
      {e.openAttemptId ? <Badge label="In progress" tone="warning" /> : null}
      <View style={styles.score}>
        <Text variant="label" tabular style={e.lastRatio != null ? { color } : undefined}>
          {formatRatio(e.lastRatio)}
        </Text>
        <Text variant="caption" tone="muted" tabular>
          best {formatRatio(e.bestRatio)}
        </Text>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', gap: space[6], alignItems: 'flex-start' },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  main: { flex: 3, minWidth: 0, alignSelf: 'stretch' },
  side: { flex: 2, minWidth: 0, alignSelf: 'stretch' },
  actions: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 60, paddingVertical: space[2], borderRadius: 8 },
  score: { alignItems: 'flex-end', minWidth: 64 },
});
