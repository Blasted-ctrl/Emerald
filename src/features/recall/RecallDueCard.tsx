import { useRouter } from 'expo-router';
import { ChevronRight, EyeOff } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Card, Dot, PressableScale, SectionHeader, Text } from '@/components/ui';
import { db } from '@/database/client';
import { recallRepo } from '@/database/repositories/recall';
import { useQuery } from '@/hooks/useQuery';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

/**
 * Notebooks with recall covers due. Opens the notebook in practice mode at
 * the first page with a cover. Renders nothing when none are due.
 */
export function RecallDueCard({ minute }: { minute: number }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { data } = useQuery(
    () => recallRepo.dueByNotebook(db(), Date.now()),
    ['recall', 'notebooks'],
    [minute],
  );
  if (!data?.length) return null;
  const total = data.reduce((s, d) => s + d.due, 0);
  return (
    <View style={{ gap: space[2], marginBottom: space[5] }}>
      <SectionHeader
        title="Covered notes due"
        detail={`${total} ${total === 1 ? 'cover' : 'covers'}`}
      />
      <Card padded={false}>
        {data.map((d, i) => (
          <PressableScale
            key={d.notebookId}
            static
            accessibilityRole="button"
            accessibilityLabel={`Practise ${d.title}, ${d.due} due`}
            onPress={() =>
              router.push({
                pathname: '/notebook/[id]',
                params: { id: d.notebookId, recall: '1', page: String(d.firstPageIndex) },
              })
            }
            style={({ pressed }) => [
              styles.row,
              i > 0 && {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: colors.hairline,
              },
              pressed && { backgroundColor: colors.pressed },
            ]}
          >
            <EyeOff size={18} color={colors.textMuted} strokeWidth={1.75} />
            {d.courseColor ? <Dot color={d.courseColor} /> : null}
            <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
              {d.title}
            </Text>
            <Text variant="mono" tone="accent">
              {d.due} due
            </Text>
            <ChevronRight size={16} color={colors.textMuted} strokeWidth={1.75} />
          </PressableScale>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[4],
    minHeight: 48,
  },
});
