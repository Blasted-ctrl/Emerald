import { useRouter } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Divider, IconButton, SectionHeader, Text } from '@/components/ui';
import { db } from '@/database/client';
import { practiceRepo, type OpenAttempt } from '@/database/repositories/practice';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';
import type { ID } from '@/types/models';
import { format } from '@/utils/date';

export async function discardAttempt(a: Pick<OpenAttempt, 'id'> & { answeredCount?: number }): Promise<boolean> {
  const ok = await confirm({
    title: 'Discard this attempt?',
    message: 'The answers you gave in it will be deleted. This cannot be undone.',
    details: a.answeredCount != null ? [`${a.answeredCount} answer${a.answeredCount === 1 ? '' : 's'} saved`] : undefined,
    confirmLabel: 'Discard',
    destructive: true,
  });
  if (!ok) return false;
  try {
    await mutate(['practice'], () => practiceRepo.removeAttempt(db(), a.id));
    return true;
  } catch (e) {
    showError(e);
    return false;
  }
}

/** Unfinished attempts with Resume; renders nothing when there are none. */
export function OpenAttempts({ courseId }: { courseId?: ID }) {
  const router = useRouter();
  const { data } = useQuery(() => practiceRepo.listOpenAttempts(db(), { courseId }), ['practice'], [courseId]);
  if (!data?.length) return null;
  return (
    <Card>
      <SectionHeader title="Unfinished" detail={String(data.length)} />
      {data.map((a, i) => (
        <View key={a.id}>
          {i > 0 ? <Divider /> : null}
          <View style={styles.row}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="bodyMedium" numberOfLines={1}>
                {a.examTitle}
              </Text>
              <Text variant="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                {a.answeredCount} of {a.questionCount} answered · {a.mode === 'simulation' ? 'Simulation' : 'Practice'} · started {format.dateTime(a.startedAt)}
              </Text>
            </View>
            <IconButton icon={Trash2} label={`Discard attempt at ${a.examTitle}`} onPress={() => discardAttempt(a)} />
            <Button label="Resume" size="sm" variant="primary" onPress={() => router.push(`/exams/attempt/${a.id}`, { withAnchor: true })} />
          </View>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 56, paddingVertical: space[2] },
});
