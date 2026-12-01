import { useRouter } from 'expo-router';
import { CircleCheck, Plus, Undo2 } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Text } from '@/components/ui';
import { db } from '@/database/client';
import { flashcardsRepo } from '@/database/repositories/flashcards';
import { useQuery } from '@/hooks/useQuery';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, space } from '@/theme/tokens';
import { formatDuration } from '@/utils/date';

import { GradeBadge } from './DeckHistory';
import { percent, plural } from './format';
import type { SessionResult } from './session';
import { summarize } from './session';
import { GRADES } from './srs';

const MORE_NEW = 10;

/** End of a session: what was studied, recall, and what to do next. */
export function StudySummary({
  deckId,
  results,
  onUndo,
  undoing,
  onStudyMore,
}: {
  deckId: string | null;
  results: SessionResult[];
  onUndo?: () => void;
  undoing?: boolean;
  onStudyMore: (extraNew: number) => void;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const s = summarize(results);
  const deck = useQuery(async () => (deckId ? flashcardsRepo.getDeck(db(), deckId) : null), ['flashcards'], [deckId]);
  const moreNew = deck.data && deck.data.newToday === 0 ? deck.data.fresh : 0;
  const back = () => (router.canGoBack() ? router.back() : router.replace(deckId ? `/flashcards/${deckId}` : '/flashcards'));

  return (
    <View style={styles.center}>
      <Card style={styles.card}>
        <View style={styles.head}>
          <CircleCheck size={iconSize.lg} color={colors.accent} strokeWidth={iconStroke} />
          <Text variant="heading" accessibilityRole="header">
            {s.answers ? 'Session complete' : 'Nothing to study'}
          </Text>
        </View>
        {s.answers ? (
          <>
            <View style={styles.figures}>
              <Figure label="Cards" value={String(s.cards)} />
              <Figure label="Answers" value={String(s.answers)} />
              <Figure label="Recall" value={percent(s.recall)} />
              <Figure label="Time" value={formatDuration(s.totalMs / 1000)} />
            </View>
            <View style={styles.grades}>
              {GRADES.map(({ grade }) => (
                <View key={grade} style={styles.grade}>
                  <GradeBadge grade={grade} />
                  <Text variant="bodyMedium" tabular>
                    {s.byGrade[grade]}
                  </Text>
                </View>
              ))}
            </View>
            <Text variant="small" tone="secondary">
              {s.newCards ? `${plural(s.newCards, 'new card')} started. ` : ''}Every rating is saved. Cards come back when FSRS predicts you are about to forget them.
            </Text>
          </>
        ) : (
          <Text variant="body" tone="secondary">
            No cards are due right now. Come back later or add new cards.
          </Text>
        )}
        <View style={styles.actions}>
          {onUndo ? <Button label="Undo last rating" icon={Undo2} variant="ghost" loading={undoing} onPress={onUndo} /> : null}
          {moreNew ? (
            <Button label={`Learn ${Math.min(MORE_NEW, moreNew)} more new`} icon={Plus} onPress={() => onStudyMore(MORE_NEW)} />
          ) : null}
          <Button label={deckId ? 'Back to deck' : 'Back to decks'} variant="primary" onPress={back} />
        </View>
      </Card>
    </View>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 2, minWidth: 96 }}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="figure" tabular>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[4] },
  card: { width: '100%', maxWidth: 640, gap: space[5] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  figures: { flexDirection: 'row', flexWrap: 'wrap', gap: space[6] },
  grades: { flexDirection: 'row', flexWrap: 'wrap', gap: space[5] },
  grade: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], justifyContent: 'flex-end' },
});
