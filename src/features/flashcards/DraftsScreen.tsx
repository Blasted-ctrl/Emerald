import { usePreventRemove, useRouter } from 'expo-router';
import { Check, Layers, Pencil, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, EmptyState, IconButton, Meta, Screen, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { flashcardsRepo, validateCard, type Deck } from '@/database/repositories/flashcards';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';
import type { ID } from '@/types/models';

import { CardFace } from './CardFace';
import { useCardDrafts, type CardDraft, type DraftItem } from './drafts';
import { FilterChips } from './FilterChips';
import { plural } from './format';

const NEW_DECK = '__new';

/** Picks the deck drafts go to: the requested one, else a deck of the course, else the latest deck. */
function defaultTarget(decks: Deck[], deckId: ID | null, courseId: ID | null): string {
  if (deckId && decks.some((d) => d.id === deckId)) return deckId;
  const forCourse = courseId ? decks.find((d) => d.courseId === courseId) : undefined;
  return forCourse?.id ?? decks[0]?.id ?? NEW_DECK;
}

const SOURCE_LABELS: Record<CardDraft['sourceType'], string> = {
  ai: 'AI generated',
  tutor: 'From the tutor',
  notebook: 'From notes',
  document: 'From a document',
  manual: 'Written by you',
};

/** `/flashcards/drafts`: review proposed cards, choose a deck, save them all. */
export function DraftsScreen() {
  const { data, loading } = useQuery(() => flashcardsRepo.listDecks(db()), [], []);
  const deckId = useCardDrafts((s) => s.deckId);
  const courseId = useCardDrafts((s) => s.courseId);
  if (loading || !data) return <Screen title="" back>{null}</Screen>;
  return <DraftsReview key={`${deckId ?? ''}:${courseId ?? ''}`} decks={data} initialTarget={defaultTarget(data, deckId, courseId)} courseId={courseId} />;
}

function DraftsReview({ decks, initialTarget, courseId }: { decks: Deck[]; initialTarget: string; courseId: ID | null }) {
  const router = useRouter();
  const items = useCardDrafts((s) => s.items);
  const clear = useCardDrafts((s) => s.clear);
  const [target, setTarget] = useState(initialTarget);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  usePreventRemove(items.length > 0 && !done, ({ repeat }) => {
    confirm({
      title: `Discard ${plural(items.length, 'card')}?`,
      message: 'These cards have not been saved to a deck.',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep reviewing',
      destructive: true,
    }).then((ok) => {
      if (ok) {
        clear();
        repeat();
      }
    });
  });

  const invalid = items.map((d) => validateCard(d)).filter(Boolean).length;
  const canSave = items.length > 0 && !invalid && (target !== NEW_DECK || newName.trim().length > 0) && !saving;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      let deckId = target;
      let deckName = decks.find((d) => d.id === target)?.name ?? '';
      await mutate(['flashcards'], async () => {
        if (target === NEW_DECK) {
          deckId = await flashcardsRepo.createDeck(db(), { name: newName, courseId });
          deckName = newName.trim();
        }
        await flashcardsRepo.createCards(
          db(),
          deckId,
          items.map((d) => ({ front: d.front, back: d.back, topic: d.topic ?? null, sourceType: d.sourceType, sourceRef: d.sourceRef ?? null })),
        );
      });
      const saved = items.length;
      setDone(true);
      clear();
      showToast({ message: `Saved ${plural(saved, 'card')} to ${deckName}` });
      requestAnimationFrame(() => router.replace(`/flashcards/${deckId}`));
    } catch (e) {
      showError(e, 'The cards could not be saved');
      setSaving(false);
    }
  };

  if (!items.length) {
    return (
      <Screen title="Review cards" back>
        <Card>
          <EmptyState icon={Layers} title="No cards to review" body="Cards proposed by AI generation, the tutor or your notes appear here before they are saved." />
        </Card>
      </Screen>
    );
  }

  const options = [
    ...decks.map((d) => ({ value: d.id, label: d.name, color: d.courseColor })),
    { value: NEW_DECK, label: 'New deck' },
  ];

  return (
    <Screen
      back
      title="Review cards"
      subtitle={`${plural(items.length, 'card')} ready. Edit or remove any before saving.`}
      actions={<Button label={`Save ${plural(items.length, 'card')}`} icon={Check} variant="primary" loading={saving} disabled={!canSave} onPress={save} />}
    >
      <View style={{ gap: space[5] }}>
        <Card style={{ gap: space[3] }}>
          <Text variant="label" tone="secondary">
            Save to
          </Text>
          <FilterChips options={options} value={target} onChange={setTarget} accessibilityLabel="Deck to save to" />
          {target === NEW_DECK ? <TextField label="New deck name" required value={newName} onChangeText={setNewName} placeholder="Chapter 3: Fourier series" maxLength={160} /> : null}
          {invalid ? (
            <Text variant="small" tone="danger">
              {plural(invalid, 'card')} {invalid === 1 ? 'has' : 'have'} an empty side. Fill it in or remove the card.
            </Text>
          ) : null}
        </Card>
        {items.map((d, i) => (
          <DraftCard key={d.key} draft={d} index={i} />
        ))}
      </View>
    </Screen>
  );
}

function DraftCard({ draft, index }: { draft: DraftItem; index: number }) {
  const { isTablet } = useLayout();
  const update = useCardDrafts((s) => s.update);
  const remove = useCardDrafts((s) => s.remove);
  const [editing, setEditing] = useState(false);
  const problem = validateCard(draft);
  // Page markers like "[Lecture 4, page 2]" are worth showing; internal ids (e.g. a tutor conversation) are not.
  const ref = draft.sourceRef?.startsWith('[') ? draft.sourceRef : null;
  const meta = [SOURCE_LABELS[draft.sourceType], ref, draft.topic].filter(Boolean).join('  ·  ');

  return (
    <Card style={{ gap: space[4] }}>
      <View style={styles.head}>
        <Text variant="label" tone="muted" tabular>
          {index + 1}
        </Text>
        <View style={{ flex: 1 }}>
          <Meta>{meta}</Meta>
        </View>
        <IconButton icon={editing ? Check : Pencil} label={editing ? `Done editing card ${index + 1}` : `Edit card ${index + 1}`} selected={editing} onPress={() => setEditing((e) => !e)} />
        <IconButton icon={Trash2} label={`Remove card ${index + 1}`} tone="danger" onPress={() => remove(draft.key)} />
      </View>
      {editing ? (
        <View style={[styles.sides, isTablet && styles.sidesRow]}>
          <TextField label="Front" value={draft.front} onChangeText={(front) => update(draft.key, { front })} multiline maxLength={8000} containerStyle={styles.side} />
          <TextField label="Back" value={draft.back} onChangeText={(back) => update(draft.key, { back })} multiline maxLength={8000} containerStyle={styles.side} />
          <TextField label="Topic" value={draft.topic ?? ''} onChangeText={(topic) => update(draft.key, { topic: topic || null })} maxLength={80} containerStyle={isTablet ? styles.topic : undefined} />
        </View>
      ) : null}
      <View style={[styles.sides, isTablet && styles.sidesRow]}>
        <View style={[styles.side, { gap: space[2] }]}>
          <Text variant="caption" tone="muted">
            Front
          </Text>
          <CardFace text={draft.front} image={null} size="small" label="Front" />
        </View>
        <View style={[styles.side, { gap: space[2] }]}>
          <Text variant="caption" tone="muted">
            Back
          </Text>
          <CardFace text={draft.back} image={null} size="small" label="Back" />
        </View>
      </View>
      {problem ? (
        <Text variant="small" tone="danger">
          {problem}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  sides: { gap: space[4] },
  sidesRow: { flexDirection: 'row', flexWrap: 'wrap' },
  side: { flex: 1, minWidth: 0 },
  topic: { flexBasis: '100%' },
});
