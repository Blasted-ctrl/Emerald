import { useRouter } from 'expo-router';
import { History } from 'lucide-react-native';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Button, PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import { closedNotesRepo } from '@/database/repositories/closedNotes';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';

/** "Pick up where you left off": the last notebooks closed, each reopening at the page it was closed on. */
export function RecentlyClosed() {
  const router = useRouter();
  const { colors } = useTheme();
  const recent = useQuery(() => closedNotesRepo.recent(db(), 8), ['links', 'notebooks'], []);
  const list = recent.data ?? [];
  if (!list.length) return null;
  return (
    <View style={styles.wrap} accessibilityRole="list" accessibilityLabel="Recently closed">
      <View style={styles.head}>
        <History size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
        <Text variant="label" tone="secondary" style={{ flex: 1 }}>
          Recently closed
        </Text>
        <Button
          label="Clear"
          size="sm"
          variant="ghost"
          onPress={() => mutate(['links'], () => closedNotesRepo.clear(db())).catch(showError)}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {list.map((n) => (
          <PressableScale
            key={n.notebookId}
            accessibilityRole="button"
            accessibilityLabel={`${n.title}, page ${n.page + 1}`}
            accessibilityHint="Reopens the notebook at this page"
            onPress={() => router.push(`/notebook/${n.notebookId}?page=${n.page}`)}
            style={[styles.chip, { backgroundColor: colors.surface, borderColor: colors.hairline }]}
          >
            <View style={[styles.dot, { backgroundColor: n.courseColor ?? colors.hairlineStrong }]} />
            <View style={{ maxWidth: 200 }}>
              <Text variant="label" numberOfLines={1}>
                {n.title}
              </Text>
              <Text variant="caption" tone="muted">
                Page {n.page + 1} of {n.pageCount}
              </Text>
            </View>
          </PressableScale>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[2], paddingBottom: space[4] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  row: { gap: space[2] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingVertical: space[2],
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 48,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
