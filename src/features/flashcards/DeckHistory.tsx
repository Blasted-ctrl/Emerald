import { useRouter } from 'expo-router';
import { History } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Card, Divider, EmptyState, Meta, PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import { flashcardsRepo, type ReviewRecord } from '@/database/repositories/flashcards';
import { useQuery } from '@/hooks/useQuery';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { format } from '@/utils/date';

import { formatSeconds, GRADE_LABELS, stateLabel } from './format';
import { formatInterval, type Grade } from './srs';

const LIMIT = 150;

/** The deck's most recent reviews: card, rating, when and the next interval. */
export function DeckHistory({ deckId }: { deckId: string }) {
  const router = useRouter();
  const { data, loading, error } = useQuery(() => flashcardsRepo.reviewHistory(db(), { deckId, limit: LIMIT }), ['flashcards'], [deckId]);
  if (loading) return null;
  if (error) {
    return (
      <Card>
        <EmptyState icon={History} title="History could not be loaded" body={error.message} compact />
      </Card>
    );
  }
  if (!data?.length) {
    return (
      <Card>
        <EmptyState icon={History} title="No reviews yet" body="Every rating you give in a study session is listed here, newest first." compact />
      </Card>
    );
  }
  return (
    <View style={{ gap: space[3] }}>
      <Card padded={false}>
        {data.map((r, i) => (
          <View key={r.id}>
            {i > 0 ? <Divider inset={space[5]} /> : null}
            <HistoryRow record={r} onPress={() => router.push(`/flashcards/card?id=${r.cardId}`)} />
          </View>
        ))}
      </Card>
      {data.length === LIMIT ? (
        <Text variant="caption" tone="muted" align="center">
          Showing the latest {LIMIT} reviews
        </Text>
      ) : null}
    </View>
  );
}

export function GradeBadge({ grade }: { grade: Grade }) {
  const { colors } = useTheme();
  const tone = grade === 1 ? colors.danger : grade === 2 ? colors.warning : grade === 4 ? colors.accent : colors.text;
  const bg = grade === 1 ? colors.dangerSoft : grade === 4 ? colors.accentSoft : colors.raised;
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text variant="label" style={{ color: tone }}>
        {GRADE_LABELS[grade]}
      </Text>
    </View>
  );
}

function HistoryRow({ record: r, onPress }: { record: ReviewRecord; onPress: () => void }) {
  const { colors } = useTheme();
  const front = r.front.replace(/\s+/g, ' ').trim() || 'Image card';
  // FSRS-7 schedules in fractional days.
  const next = r.scheduledDays > 0 ? `next in ${formatInterval(r.scheduledDays * 86_400_000)}` : 'due again now';
  return (
    <PressableScale
      static
      accessibilityRole="button"
      accessibilityLabel={`${GRADE_LABELS[r.rating]} on ${front.slice(0, 60)}, ${format.dateTime(r.reviewedAt)}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
    >
      <GradeBadge grade={r.rating} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="body" numberOfLines={1}>
          {front}
        </Text>
        <Meta>
          {[`was ${stateLabel(r).toLowerCase()}`, next, r.durationMs != null ? formatSeconds(r.durationMs) : null].filter(Boolean).join('  ·  ')}
        </Meta>
      </View>
      <Text variant="small" tone="secondary" tabular>
        {format.dateTime(r.reviewedAt)}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 60, paddingHorizontal: space[5], paddingVertical: space[2] },
  badge: { minWidth: 56, alignItems: 'center', paddingHorizontal: space[2], paddingVertical: 2, borderRadius: radius.sm },
});
