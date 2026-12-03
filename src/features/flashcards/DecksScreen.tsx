import { useRouter } from 'expo-router';
import { GraduationCap, Layers, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, EmptyState, Screen } from '@/components/ui';
import { db } from '@/database/client';
import { flashcardsRepo, type Deck } from '@/database/repositories/flashcards';
import { useLayout } from '@/hooks/useLayout';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { space } from '@/theme/tokens';

import { RecallDueCard } from '../recall/RecallDueCard';
import { DeckTile } from './DeckTile';
import { FilterChips, type ChipOption } from './FilterChips';
import { plural } from './format';

const ALL = '__all';
const NONE = '__none';

function courseOptions(decks: Deck[]): ChipOption<string>[] {
  const seen = new Map<string, ChipOption<string>>();
  let unfiled = 0;
  for (const d of decks) {
    if (!d.courseId) {
      unfiled++;
      continue;
    }
    const existing = seen.get(d.courseId);
    if (existing) existing.count = (existing.count ?? 0) + 1;
    else seen.set(d.courseId, { value: d.courseId, label: d.courseName ?? 'Course', color: d.courseColor, count: 1 });
  }
  return [
    { value: ALL, label: 'All decks', count: decks.length },
    ...[...seen.values()].sort((a, b) => a.label.localeCompare(b.label)),
    ...(unfiled ? [{ value: NONE, label: 'No course', count: unfiled }] : []),
  ];
}

export function DecksScreen() {
  const router = useRouter();
  const { contentWidth } = useLayout();
  // Due counts depend on the clock: refresh every minute while open.
  const minute = useNow(60_000);
  const { data, loading, error, reload } = useQuery(() => flashcardsRepo.listDecks(db(), {}, Date.now()), ['flashcards', 'courses'], [minute]);
  const [filter, setFilter] = useState(ALL);

  const decks = data ?? [];
  const options = courseOptions(decks);
  const active = options.some((o) => o.value === filter) ? filter : ALL;
  const shown = decks.filter((d) => active === ALL || (active === NONE ? !d.courseId : d.courseId === active));
  const ready = decks.reduce((sum, d) => sum + d.due + d.newToday, 0);
  const cards = decks.reduce((sum, d) => sum + d.total, 0);
  const columns = contentWidth >= 1000 ? 3 : contentWidth >= 600 ? 2 : 1;

  return (
    <Screen
      title="Flashcards"
      subtitle={data ? `${plural(decks.length, 'deck')}, ${plural(cards, 'card')}` : undefined}
      actions={
        decks.length ? (
          <>
            <Button label="New deck" icon={Plus} onPress={() => router.push('/flashcards/deck-form')} />
            <Button
              label={ready ? `Study all due (${ready})` : 'Nothing due'}
              icon={GraduationCap}
              variant="primary"
              disabled={!ready}
              accessibilityHint={ready ? undefined : 'No cards are due in any deck right now'}
              onPress={() => router.push('/flashcards/study?deck=all')}
            />
          </>
        ) : undefined
      }
    >
      <RecallDueCard minute={minute} />
      {error ? (
        <Card>
          <EmptyState icon={Layers} title="Decks could not be loaded" body={error.message} action={<Button label="Retry" onPress={reload} />} />
        </Card>
      ) : loading ? null : !decks.length ? (
        <Card>
          <EmptyState
            icon={Layers}
            title="No decks yet"
            body="A deck holds the cards for one subject or chapter. Emerald schedules every card with FSRS, so each one comes back just before you would forget it."
            action={<Button label="Create a deck" icon={Plus} variant="primary" onPress={() => router.push('/flashcards/deck-form')} />}
          />
        </Card>
      ) : (
        <View style={{ gap: space[5] }}>
          {options.length > 2 ? <FilterChips options={options} value={active} onChange={setFilter} accessibilityLabel="Filter decks by course" /> : null}
          <View style={styles.grid}>
            {shown.map((d) => (
              <View key={d.id} style={{ width: `${100 / columns}%`, padding: space[2] }}>
                <DeckTile deck={d} onPress={() => router.push(`/flashcards/${d.id}`)} />
              </View>
            ))}
          </View>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', margin: -space[2] },
});
