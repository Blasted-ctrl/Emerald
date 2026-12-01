import { useLocalSearchParams } from 'expo-router';
import { Layers } from 'lucide-react-native';
import { useState } from 'react';

import { Button, Card, EmptyState, Screen } from '@/components/ui';
import { db } from '@/database/client';
import { flashcardsRepo } from '@/database/repositories/flashcards';
import { useQuery } from '@/hooks/useQuery';

import { LEARN_AHEAD_MS } from './srs';
import { StudySession } from './StudySession';

/** `/flashcards/study?deck=<id|all>`: loads the queue once, then hands it to the session. */
export function StudyScreen() {
  const { deck = 'all' } = useLocalSearchParams<{ deck?: string }>();
  const deckId = deck === 'all' ? null : deck;
  // Extra new cards beyond today's limit, requested from the finish screen.
  const [more, setMore] = useState({ extraNew: 0, round: 0 });
  // No table dependencies: the session's own writes must not reload the queue.
  const { data, loading, error, reload } = useQuery(
    async () => {
      const now = Date.now();
      const [cards, upcoming, info] = await Promise.all([
        flashcardsRepo.studyQueue(db(), deckId, { now, extraNew: more.extraNew }),
        flashcardsRepo.upcomingLearning(db(), deckId, now, now + LEARN_AHEAD_MS),
        deckId ? flashcardsRepo.getDeck(db(), deckId, now) : Promise.resolve(null),
      ]);
      return { cards, upcoming, deck: info, now };
    },
    [],
    [deckId, more.extraNew, more.round],
  );

  if (loading) return <Screen title="" back>{null}</Screen>;
  if (error || !data || (deckId && !data.deck)) {
    return (
      <Screen title="Study" back>
        <Card>
          <EmptyState
            icon={Layers}
            title={error ? 'The study queue could not be loaded' : 'This deck no longer exists'}
            body={error?.message}
            action={error ? <Button label="Retry" onPress={reload} /> : undefined}
          />
        </Card>
      </Screen>
    );
  }

  return (
    <StudySession
      key={data.now}
      deckId={deckId}
      title={data.deck?.name ?? 'All decks'}
      cards={data.cards}
      upcoming={data.upcoming}
      loadedAt={data.now}
      onStudyMore={(extraNew) => setMore((m) => ({ extraNew, round: m.round + 1 }))}
    />
  );
}
