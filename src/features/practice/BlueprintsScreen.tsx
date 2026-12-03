import { useRouter } from 'expo-router';
import { LayoutList, Plus } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Button, Card, EmptyState, PressableScale, Screen, Text } from '@/components/ui';
import { db } from '@/database/client';
import { blueprintsRepo } from '@/database/repositories/blueprints';
import { useQuery } from '@/hooks/useQuery';
import { space } from '@/theme/tokens';

import { ASSESSMENT_LABELS } from './assessment';
import { blueprintPoints, blueprintQuestionCount } from './blueprint';

/** Saved exam blueprints: the mix of assessment types a generated exam should follow. */
export function BlueprintsScreen() {
  const router = useRouter();
  const { data } = useQuery(() => blueprintsRepo.list(db()), ['practice']);
  return (
    <Screen
      back
      title="Blueprints"
      subtitle="The mix of question kinds an exam should test: explain, derive, spot the error, predict and more."
      actions={<Button label="New blueprint" variant="primary" icon={Plus} onPress={() => router.push('/blueprint-form')} />}
    >
      {data?.length ? (
        <View style={{ gap: space[3] }}>
          {data.map((b) => (
            <PressableScale key={b.id} accessibilityRole="button" accessibilityLabel={`${b.name}. Edit`} onPress={() => router.push({ pathname: '/blueprint-form', params: { id: b.id } })}>
              <Card>
                <View style={styles.head}>
                  <Text variant="bodyMedium" style={{ flex: 1 }} numberOfLines={1}>
                    {b.name}
                  </Text>
                  <Text variant="mono" tone="muted" tabular>
                    {blueprintQuestionCount(b.spec)} q · {blueprintPoints(b.spec)} pts{b.spec.timeLimitMinutes ? ` · ${b.spec.timeLimitMinutes} min` : ''}
                  </Text>
                </View>
                <Text variant="small" tone="secondary" style={{ marginTop: space[1] }} numberOfLines={2}>
                  {[b.courseName, b.spec.sections.map((s) => `${s.count} ${ASSESSMENT_LABELS[s.assessment].toLowerCase()}`).join(', ')].filter(Boolean).join('  ·  ')}
                </Text>
              </Card>
            </PressableScale>
          ))}
        </View>
      ) : (
        <EmptyState
          icon={LayoutList}
          title="No blueprints yet"
          body="Start from a template such as a conceptual check or a problem-solving exam, then adjust it."
          action={<Button label="New blueprint" variant="primary" icon={Plus} onPress={() => router.push('/blueprint-form')} />}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
});
