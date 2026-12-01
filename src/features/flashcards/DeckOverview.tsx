import { useRouter } from 'expo-router';
import { GraduationCap } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Text } from '@/components/ui';
import type { DeckStats, DueCount, Flashcard } from '@/database/repositories/flashcards';
import { useLayout } from '@/hooks/useLayout';
import { space } from '@/theme/tokens';

import { nothingDueReason, percent, plural } from './format';
import { MasteryBar } from './MasteryBar';

/** Deck header panel: what is due, the study button, recall and mastery. */
export function DeckOverview({
  deckId,
  stats,
  due,
  cards,
  now,
}: {
  deckId: string;
  stats: DeckStats;
  due: DueCount;
  cards: Flashcard[];
  now: number;
}) {
  const router = useRouter();
  const { isTablet } = useLayout();
  const reason = nothingDueReason(cards, due, now);
  const breakdown = [
    due.learning ? `${due.learning} learning` : null,
    due.review ? `${due.review} to review` : null,
    due.fresh ? `${due.fresh} new` : null,
  ].filter(Boolean);

  return (
    <Card style={{ gap: space[5] }}>
      <View style={[styles.top, !isTablet && styles.topPhone]}>
        <View style={{ flex: 1, gap: space[1] }}>
          <Text variant="caption" tone="muted">
            Ready to study
          </Text>
          <Text variant="figure" tabular>
            {due.total}
          </Text>
          <Text variant="small" tone="secondary">
            {reason ?? breakdown.join(', ')}
          </Text>
        </View>
        <Button
          label={due.total ? `Study ${plural(due.total, 'card')}` : 'Study'}
          icon={GraduationCap}
          variant="primary"
          disabled={!due.total}
          accessibilityHint={reason ?? undefined}
          onPress={() => router.push(`/flashcards/study?deck=${deckId}`)}
          block={!isTablet}
        />
      </View>
      <View style={styles.figures}>
        <Figure label="Reviewed today" value={String(stats.reviewedToday)} />
        <Figure
          label="Recall, 30 days"
          value={percent(stats.recallRate)}
          detail={stats.reviews30d ? plural(stats.reviews30d, 'review') : 'No reviews of learned cards yet'}
        />
        <Figure label="Mastered" value={stats.total ? percent(stats.mastered / stats.total) : '–'} detail={`${stats.mastered} of ${stats.total}`} />
        {stats.suspended ? <Figure label="Suspended" value={String(stats.suspended)} /> : null}
      </View>
      <MasteryBar fresh={stats.fresh} learning={stats.learning} young={stats.young} mastered={stats.mastered} />
    </Card>
  );
}

function Figure({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <View style={styles.figure}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="heading" tabular>
        {value}
      </Text>
      {detail ? (
        <Text variant="caption" tone="secondary" tabular>
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'flex-end', gap: space[4] },
  topPhone: { flexDirection: 'column', alignItems: 'stretch' },
  figures: { flexDirection: 'row', flexWrap: 'wrap', gap: space[6] },
  figure: { gap: 2, minWidth: 120 },
});
