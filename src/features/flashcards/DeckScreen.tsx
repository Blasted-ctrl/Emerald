import { useLocalSearchParams, useRouter } from 'expo-router';
import { Layers, Pencil, Plus, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, CourseTab, EmptyState, IconButton, Screen, TabStrip } from '@/components/ui';
import { db } from '@/database/client';
import { flashcardsRepo } from '@/database/repositories/flashcards';
import { useLayout } from '@/hooks/useLayout';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { space } from '@/theme/tokens';

import { DeckCardList } from './DeckCardList';
import { DeckHistory } from './DeckHistory';
import { DeckOverview } from './DeckOverview';

async function loadDeck(id: string) {
  const now = Date.now();
  const deck = await flashcardsRepo.getDeck(db(), id, now);
  if (!deck) return null;
  const [cards, stats, due] = await Promise.all([
    flashcardsRepo.listCards(db(), id),
    flashcardsRepo.stats(db(), id, now),
    flashcardsRepo.dueCount(db(), id, now),
  ]);
  return { deck, cards, stats, due, now };
}

type Tab = 'cards' | 'history';

export function DeckScreen() {
  const { deckId } = useLocalSearchParams<{ deckId: string }>();
  const router = useRouter();
  const { isTablet } = useLayout();
  const minute = useNow(60_000);
  const [tab, setTab] = useState<Tab>('cards');
  const { data, loading, error, reload } = useQuery(() => loadDeck(deckId), ['flashcards', 'courses'], [deckId, minute]);

  if (loading) return <Screen title="" back>{null}</Screen>;
  if (error || !data) {
    return (
      <Screen title="Deck" back>
        <Card>
          <EmptyState
            icon={Layers}
            title={error ? 'This deck could not be loaded' : 'This deck no longer exists'}
            body={error?.message}
            action={error ? <Button label="Retry" onPress={reload} /> : undefined}
          />
        </Card>
      </Screen>
    );
  }

  const { deck } = data;
  const subtitle = [deck.courseName, deck.description].filter(Boolean).join('  ·  ');

  return (
    <Screen
      back
      title={deck.name}
      subtitle={subtitle || undefined}
      leading={deck.courseColor ? <CourseTab color={deck.courseColor} height={44} /> : undefined}
      actions={
        <>
          <IconButton icon={Pencil} label="Edit or delete deck" onPress={() => router.push(`/flashcards/deck-form?id=${deck.id}`)} />
          <Button
            label={isTablet ? 'Generate with AI' : 'Generate'}
            icon={Sparkles}
            onPress={() => router.push(`/flashcards/generate?deckId=${deck.id}`)}
          />
          <Button label="Add card" icon={Plus} onPress={() => router.push(`/flashcards/card?deckId=${deck.id}`)} />
        </>
      }
      toolbar={
        <TabStrip
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'cards', label: 'Cards', count: deck.total },
            { value: 'history', label: 'Review history' },
          ]}
        />
      }
    >
      {tab === 'cards' ? (
        <View style={{ gap: space[6] }}>
          <DeckOverview deckId={deck.id} stats={data.stats} due={data.due} cards={data.cards} now={data.now} />
          <DeckCardList deckId={deck.id} cards={data.cards} now={data.now} />
        </View>
      ) : (
        <DeckHistory deckId={deck.id} />
      )}
    </Screen>
  );
}
