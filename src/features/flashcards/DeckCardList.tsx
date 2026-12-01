import { useRouter } from 'expo-router';
import { ImageIcon, Plus, Search, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RichText } from '@/components/rich';
import { Button, Card, Divider, EmptyState, Meta, PressableScale, Text, TextField } from '@/components/ui';
import type { Flashcard } from '@/database/repositories/flashcards';
import { useLayout } from '@/hooks/useLayout';
import { useTheme } from '@/theme/ThemeProvider';
import { iconStroke, space } from '@/theme/tokens';

import { FilterChips } from './FilterChips';
import { dueLabel, stateLabel } from './format';
import { CardState } from './srs';

type Filter = 'all' | 'due' | 'new' | 'suspended';
const PAGE = 40;

export function filterCards(cards: readonly Flashcard[], filter: Filter, query: string, now: number): Flashcard[] {
  const q = query.trim().toLowerCase();
  return cards.filter((c) => {
    if (filter === 'due' && (c.suspended || c.state === CardState.New || c.dueAt > now)) return false;
    if (filter === 'new' && (c.suspended || c.state !== CardState.New)) return false;
    if (filter === 'suspended' && !c.suspended) return false;
    if (!q) return true;
    return c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q) || (c.topic ?? '').toLowerCase().includes(q);
  });
}

/** Searchable, filterable list of a deck's cards. */
export function DeckCardList({ deckId, cards, now }: { deckId: string; cards: Flashcard[]; now: number }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);

  if (!cards.length) {
    return (
      <Card>
        <EmptyState
          icon={Plus}
          title="This deck has no cards"
          body="Write cards yourself, or generate them from your PDFs and notebook pages and review them before they are saved."
          action={
            <View style={styles.emptyActions}>
              <Button label="Add a card" icon={Plus} variant="primary" onPress={() => router.push(`/flashcards/card?deckId=${deckId}`)} />
              <Button label="Generate with AI" icon={Sparkles} onPress={() => router.push(`/flashcards/generate?deckId=${deckId}`)} />
            </View>
          }
        />
      </Card>
    );
  }

  const count = (f: Filter) => filterCards(cards, f, '', now).length;
  const shown = filterCards(cards, filter, query, now);

  return (
    <View style={{ gap: space[4] }}>
      <View style={{ gap: space[3] }}>
        <TextField label="Search cards" value={query} onChangeText={setQuery} placeholder="Front, back or topic" returnKeyType="search" autoCorrect={false} />
        <FilterChips
          accessibilityLabel="Show cards"
          value={filter}
          onChange={(f) => {
            setFilter(f);
            setLimit(PAGE);
          }}
          options={[
            { value: 'all', label: 'All', count: cards.length },
            { value: 'due', label: 'Due', count: count('due') },
            { value: 'new', label: 'New', count: count('new') },
            { value: 'suspended', label: 'Suspended', count: count('suspended') },
          ]}
        />
      </View>
      {shown.length ? (
        <Card padded={false}>
          {shown.slice(0, limit).map((c, i) => (
            <View key={c.id}>
              {i > 0 ? <Divider inset={space[5]} /> : null}
              <CardRow card={c} now={now} onPress={() => router.push(`/flashcards/card?id=${c.id}`)} />
            </View>
          ))}
        </Card>
      ) : (
        <Card>
          <EmptyState icon={Search} title="No matching cards" body="Try another search or filter." compact />
        </Card>
      )}
      {shown.length > limit ? (
        <Button label={`Show more (${shown.length - limit} left)`} onPress={() => setLimit((l) => l + PAGE)} style={{ alignSelf: 'center' }} />
      ) : null}
    </View>
  );
}

function CardRow({ card, now, onPress }: { card: Flashcard; now: number; onPress: () => void }) {
  const { colors } = useTheme();
  const { isTablet } = useLayout();
  const due = dueLabel(card, now);
  const detail = [card.suspended || card.state === CardState.New ? null : stateLabel(card), card.topic].filter(Boolean).join('  ·  ');
  const meta = (
    <View style={[styles.meta, isTablet ? styles.metaSide : styles.metaBelow]}>
      <Text variant="label" tone={card.suspended ? 'warning' : due === 'Due now' ? 'accent' : 'secondary'}>
        {due}
      </Text>
      {detail ? <Meta>{detail}</Meta> : null}
    </View>
  );
  return (
    <PressableScale
      static
      accessibilityRole="button"
      accessibilityLabel={`Edit card: ${card.front.slice(0, 80)}. ${due}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.raised : 'transparent', opacity: card.suspended ? 0.6 : 1 }]}
    >
      <View style={{ flex: 1, gap: space[2] }}>
        <View style={styles.preview} pointerEvents="none">
          {card.front.trim() ? <RichText text={card.front} size="small" /> : <Text variant="small" tone="muted">Image only</Text>}
        </View>
        {card.frontImage || card.backImage ? (
          <View style={styles.imageNote}>
            <ImageIcon size={14} color={colors.textMuted} strokeWidth={iconStroke} />
            <Text variant="caption" tone="muted">
              {card.frontImage && card.backImage ? 'Images on both sides' : card.frontImage ? 'Image on the front' : 'Image on the back'}
            </Text>
          </View>
        ) : null}
        {isTablet ? null : meta}
      </View>
      {isTablet ? meta : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  emptyActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], justifyContent: 'center' },
  row: { flexDirection: 'row', gap: space[4], paddingHorizontal: space[5], paddingVertical: space[4], minHeight: 64 },
  preview: { maxHeight: 96, overflow: 'hidden' },
  imageNote: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  meta: { gap: 2 },
  metaSide: { width: 160, alignItems: 'flex-end' },
  metaBelow: { flexDirection: 'row', alignItems: 'baseline', gap: space[3] },
});
