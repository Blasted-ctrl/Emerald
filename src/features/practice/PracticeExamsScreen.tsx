import { useRouter } from 'expo-router';
import { BookOpenCheck, ClipboardCheck, Dumbbell, LayoutList, Plus, Sparkles } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Button, Card, EmptyState, Screen } from '@/components/ui';
import { db } from '@/database/client';
import { practiceRepo } from '@/database/repositories/practice';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { space } from '@/theme/tokens';

import { ExamCard } from './ExamCard';
import { OpenAttempts } from './OpenAttempts';
import { WeakTopicsPanel } from './WeakTopicsPanel';

export function PracticeExamsScreen() {
  const router = useRouter();
  const { twoColumns, contentWidth } = useLayout();
  const { data, loading, error, reload } = useQuery(() => practiceRepo.list(db()), ['practice', 'courses']);
  const columns = contentWidth >= 1000 ? 2 : 1;

  const actions = (
    <>
      <Button label="Lessons" icon={BookOpenCheck} variant="ghost" onPress={() => router.push('/lessons')} />
      <Button label="Drills" icon={Dumbbell} variant="ghost" onPress={() => router.push('/drills')} />
      <Button label="Blueprints" icon={LayoutList} variant="ghost" onPress={() => router.push('/blueprints')} />
      <Button label="Generate with AI" icon={Sparkles} onPress={() => router.push('/exams/generate')} />
      <Button label="New exam" icon={Plus} variant="primary" onPress={() => router.push('/exams/edit')} />
    </>
  );

  return (
    <Screen
      title="Practice exams"
      subtitle={data ? `${data.length} exam${data.length === 1 ? '' : 's'}` : undefined}
      actions={actions}
    >
      <View style={[styles.columns, !twoColumns && styles.stack]}>
        <View style={[styles.main, { gap: space[6] }]}>
          <OpenAttempts />
          {loading ? null : error ? (
            <Card>
              <EmptyState
                icon={ClipboardCheck}
                title="Exams could not be loaded"
                body={error.message}
                action={<Button label="Try again" onPress={reload} />}
              />
            </Card>
          ) : data?.length ? (
            <View style={styles.grid}>
              {data.map((e) => (
                <View key={e.id} style={{ width: `${100 / columns}%`, padding: space[2] }}>
                  <ExamCard exam={e} onPress={() => router.push(`/exams/${e.id}`)} />
                </View>
              ))}
            </View>
          ) : (
            <Card>
              <EmptyState
                icon={ClipboardCheck}
                title="No practice exams yet"
                body="Write your own questions, or let the AI draft an exam from your lecture PDFs and notes. Multiple choice, true or false and numeric answers are graded on the device."
                action={
                  <View style={styles.emptyActions}>
                    <Button label="New exam" icon={Plus} variant="primary" onPress={() => router.push('/exams/edit')} />
                    <Button label="Generate with AI" icon={Sparkles} onPress={() => router.push('/exams/generate')} />
                  </View>
                }
              />
            </Card>
          )}
        </View>
        <View style={styles.side}>
          <Card>
            <WeakTopicsPanel />
          </Card>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', gap: space[6], alignItems: 'flex-start' },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  main: { flex: 3, minWidth: 0, alignSelf: 'stretch' },
  side: { flex: 2, minWidth: 0, alignSelf: 'stretch', maxWidth: 440 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', margin: -space[2] },
  emptyActions: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap', justifyContent: 'center' },
});
