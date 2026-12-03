import { useRouter } from 'expo-router';
import { NotebookPen, Plus } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Button, Card, CourseTab, EmptyState, Meta, PressableScale, Screen, Text } from '@/components/ui';
import { db } from '@/database/client';
import { notebooksRepo, type NotebookSummary } from '@/database/repositories/notebooks';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { format } from '@/utils/date';

import { PagePreview } from './PaperPreview';

export function NotebookGrid({ notebooks }: { notebooks: NotebookSummary[] }) {
  const router = useRouter();
  const { contentWidth } = useLayout();
  const columns = contentWidth >= 1000 ? 5 : contentWidth >= 600 ? 3 : 2;
  return (
    <View style={styles.grid}>
      {notebooks.map((n) => (
        <View key={n.id} style={{ width: `${100 / columns}%`, padding: space[2] }}>
          <NotebookCard notebook={n} onPress={() => router.push(`/notebook/${n.id}`)} />
        </View>
      ))}
    </View>
  );
}

function NotebookCard({ notebook: n, onPress }: { notebook: NotebookSummary; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${n.title}, ${n.pageCount} pages`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? colors.raised : colors.surface, borderColor: colors.hairline }]}
    >
      <View style={styles.cover}>
        <PagePreview template={n.paperTemplate} width={120} />
      </View>
      <View style={styles.meta}>
        {n.courseColor ? <CourseTab color={n.courseColor} height={32} /> : null}
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyMedium" numberOfLines={2}>
            {n.title}
          </Text>
          <Meta>
            {n.pageCount} {n.pageCount === 1 ? 'page' : 'pages'} · {format.dayMonth(n.lastOpenedAt ?? n.updatedAt)}
          </Meta>
        </View>
      </View>
    </PressableScale>
  );
}

export function NotebooksScreen() {
  const router = useRouter();
  const { data, loading } = useQuery(() => notebooksRepo.list(db()), ['notebooks', 'courses']);
  return (
    <Screen
      title="Notebooks"
      subtitle={data ? `${data.length} notebook${data.length === 1 ? '' : 's'}` : undefined}
      actions={<Button label="New notebook" icon={Plus} variant="primary" onPress={() => router.push('/notebook-form')} />}
    >
      {loading ? null : data?.length ? (
        <NotebookGrid notebooks={data} />
      ) : (
        <Card>
          <EmptyState
            icon={NotebookPen}
            title="No notebooks yet"
            body="Handwritten notes are stored as editable ink, not images, so you can erase, select and move anything later."
            action={<Button label="Create a notebook" icon={Plus} variant="primary" onPress={() => router.push('/notebook-form')} />}
          />
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', margin: -space[2] },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  cover: { alignItems: 'center', paddingVertical: space[4] },
  meta: { flexDirection: 'row', gap: space[3], padding: space[4], paddingTop: 0, alignItems: 'flex-start' },
});
