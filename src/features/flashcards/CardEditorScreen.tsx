import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { Layers, Pause, Play, RotateCcw, Trash2 } from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Button, Card, EmptyState, Meta, Screen, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { flashcardsRepo, validateCard, type Deck, type Flashcard } from '@/database/repositories/flashcards';
import { useLayout } from '@/hooks/useLayout';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';
import { closeModal } from '@/utils/navigation';

import { FilterChips } from './FilterChips';
import { dueLabel, stateLabel } from './format';
import { deleteCardImages, pickCardImage } from './images';
import { SideEditor } from './SideEditor';
import { CardState } from './srs';

export function CardEditorScreen() {
  const { id, deckId } = useLocalSearchParams<{ id?: string; deckId?: string }>();
  const router = useRouter();
  // Loaded once: edits made here must not be overwritten by a refresh.
  const { data, loading, error } = useQuery(
    async () => ({
      card: id ? await flashcardsRepo.getCard(db(), id) : null,
      decks: await flashcardsRepo.listDecks(db()),
    }),
    [],
    [id],
  );
  if (loading) return <Screen title="" back>{null}</Screen>;
  if (error || !data || (id && !data.card)) {
    return (
      <Screen title="Card" back>
        <Card>
          <EmptyState icon={Layers} title={error ? 'This card could not be loaded' : 'This card no longer exists'} body={error?.message} />
        </Card>
      </Screen>
    );
  }
  if (!data.decks.length) {
    return (
      <Screen title="New card" back>
        <Card>
          <EmptyState
            icon={Layers}
            title="Create a deck first"
            body="Cards live in decks. Create one for the subject, then add cards to it."
            action={<Button label="New deck" variant="primary" onPress={() => router.replace('/flashcards/deck-form')} />}
          />
        </Card>
      </Screen>
    );
  }
  const presetDeck = data.card?.deckId ?? (deckId && data.decks.some((d) => d.id === deckId) ? deckId : data.decks[0]!.id);
  return <CardEditor key={id ?? 'new'} initial={data.card} decks={data.decks} presetDeckId={presetDeck} />;
}

function CardEditor({ initial, decks, presetDeckId }: { initial: Flashcard | null; decks: Deck[]; presetDeckId: string }) {
  const router = useRouter();
  const { isTablet } = useLayout();
  const now = useNow(60_000);
  const frontRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [deckId, setDeckId] = useState(presetDeckId);
  const [topic, setTopic] = useState(initial?.topic ?? '');
  const [front, setFront] = useState(initial?.front ?? '');
  const [back, setBack] = useState(initial?.back ?? '');
  const [frontImage, setFrontImage] = useState<string | null>(initial?.frontImage ?? null);
  const [backImage, setBackImage] = useState<string | null>(initial?.backImage ?? null);
  const [suspended, setSuspended] = useState(initial?.suspended ?? false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState<'front' | 'back' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [allowLeave, setAllowLeave] = useState(false);
  const [added, setAdded] = useState(0);
  // Images picked here but not saved yet; deleted if the editor closes without saving.
  const picked = useRef(new Set<string>());

  useEffect(() => {
    const pending = picked.current;
    return () => deleteCardImages([...pending]);
  }, []);

  usePreventRemove(dirty && !allowLeave, ({ repeat }) => {
    confirm({
      title: 'Discard changes?',
      message: 'Your edits to this card have not been saved.',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
      destructive: true,
    }).then((ok) => {
      if (ok) repeat();
    });
  });

  const edit =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setDirty(true);
      setProblem(null);
    };

  const leave = () => {
    setAllowLeave(true);
    requestAnimationFrame(() => closeModal(router, `/flashcards/${deckId}`));
  };

  const pick = async (side: 'front' | 'back') => {
    setPicking(side);
    try {
      const uri = await pickCardImage();
      if (!uri) return;
      picked.current.add(uri);
      edit(side === 'front' ? setFrontImage : setBackImage)(uri);
    } catch (e) {
      showError(e, 'The image could not be added');
    } finally {
      setPicking(null);
    }
  };

  const input = { front, back, frontImage, backImage, topic: topic.trim() || null };
  const canSave = !!(front.trim() || frontImage) && !!(back.trim() || backImage);

  const save = async (another: boolean) => {
    const invalid = validateCard(input);
    if (invalid) {
      setProblem(invalid);
      return;
    }
    setSaving(true);
    try {
      if (initial) {
        await mutate(['flashcards'], () => flashcardsRepo.updateCard(db(), initial.id, { ...input, deckId }));
        // Old files the card no longer uses.
        deleteCardImages([initial.frontImage, initial.backImage].filter((u) => u && u !== frontImage && u !== backImage));
      } else {
        await mutate(['flashcards'], () => flashcardsRepo.createCards(db(), deckId, [{ ...input, sourceType: 'manual' }]));
      }
      for (const uri of [frontImage, backImage]) if (uri) picked.current.delete(uri);
      deleteCardImages([...picked.current]);
      picked.current.clear();
      if (another) {
        setFront('');
        setBack('');
        setFrontImage(null);
        setBackImage(null);
        setDirty(false);
        setAdded((n) => n + 1);
        frontRef.current?.focus();
        return;
      }
      leave();
    } catch (e) {
      showError(e, 'The card could not be saved');
    } finally {
      setSaving(false);
    }
  };

  const toggleSuspended = async () => {
    if (!initial) return;
    try {
      await mutate(['flashcards'], () => flashcardsRepo.setSuspended(db(), initial.id, !suspended));
      setSuspended(!suspended);
      showToast({ message: suspended ? 'Card returned to study' : 'Card suspended. It will not come up in study sessions.' });
    } catch (e) {
      showError(e);
    }
  };

  const reset = async () => {
    if (!initial) return;
    const ok = await confirm({
      title: 'Reset progress?',
      message: 'The card is studied as new again. Its review history is kept.',
      confirmLabel: 'Reset progress',
      destructive: true,
    });
    if (!ok) return;
    try {
      await mutate(['flashcards'], () => flashcardsRepo.resetCard(db(), initial.id));
      showToast({ message: 'Progress reset' });
    } catch (e) {
      showError(e);
    }
  };

  const remove = async () => {
    if (!initial) return;
    const ok = await confirm({
      title: 'Delete this card?',
      message: 'The card and its review history will be permanently deleted.',
      confirmLabel: 'Delete card',
      destructive: true,
    });
    if (!ok) return;
    try {
      const images = await mutate(['flashcards'], () => flashcardsRepo.removeCard(db(), initial.id));
      deleteCardImages([...images, ...picked.current]);
      picked.current.clear();
      leave();
    } catch (e) {
      showError(e, 'The card could not be deleted');
    }
  };

  const deckOptions = decks.map((d) => ({ value: d.id, label: d.name, color: d.courseColor }));

  return (
    <Screen
      back
      title={initial ? 'Edit card' : 'New card'}
      subtitle={!initial && added ? `${added} added to ${decks.find((d) => d.id === deckId)?.name ?? 'the deck'}` : undefined}
      actions={
        <>
          {!initial ? <Button label="Save and add another" disabled={!canSave} loading={saving} onPress={() => save(true)} /> : null}
          <Button label={initial ? 'Save' : 'Add card'} variant="primary" disabled={!canSave} loading={saving} onPress={() => save(false)} />
        </>
      }
    >
      <View style={{ gap: space[6] }}>
        <Card style={{ gap: space[6] }}>
          <SideEditor
            ref={frontRef}
            label="Front"
            value={front}
            onChange={edit(setFront)}
            image={frontImage}
            onPickImage={() => pick('front')}
            onRemoveImage={() => edit(setFrontImage)(null)}
            picking={picking === 'front'}
            placeholder="What is the Laplace transform of $e^{at}$?"
            sideBySide={isTablet}
            autoFocus={!initial}
          />
          <SideEditor
            label="Back"
            value={back}
            onChange={edit(setBack)}
            image={backImage}
            onPickImage={() => pick('back')}
            onRemoveImage={() => edit(setBackImage)(null)}
            picking={picking === 'back'}
            placeholder="$\frac{1}{s-a}$ for $s > a$"
            sideBySide={isTablet}
          />
          {problem ? (
            <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
              {problem}
            </Text>
          ) : null}
        </Card>

        <Card style={{ gap: space[5] }}>
          <TextField label="Topic" value={topic} onChangeText={edit(setTopic)} placeholder="Optional, e.g. Convolution" maxLength={80} />
          <View style={{ gap: space[2] }}>
            <Text variant="label" tone="secondary">
              Deck
            </Text>
            <FilterChips options={deckOptions} value={deckId} onChange={edit(setDeckId)} accessibilityLabel="Deck" />
          </View>
        </Card>

        {initial ? (
          <Card style={{ gap: space[4] }}>
            <View style={styles.info}>
              <Meta>{suspended ? 'Suspended' : dueLabel(initial, now)}</Meta>
              <Meta>{stateLabel(initial)}</Meta>
              {initial.state !== CardState.New ? (
                <Meta>
                  {initial.reps} reviews, {initial.lapses} lapses
                </Meta>
              ) : null}
              {initial.sourceType && initial.sourceType !== 'manual' ? (
                <Meta>From {initial.sourceType === 'ai' ? 'AI generation' : initial.sourceType}{initial.sourceRef?.startsWith('[') ? ` ${initial.sourceRef}` : ''}</Meta>
              ) : null}
            </View>
            <View style={styles.actions}>
              <Button label={suspended ? 'Unsuspend' : 'Suspend'} icon={suspended ? Play : Pause} onPress={toggleSuspended} />
              <Button label="Reset progress" icon={RotateCcw} onPress={reset} disabled={initial.state === CardState.New} />
              <Button label="Delete card" icon={Trash2} variant="danger" onPress={remove} />
            </View>
          </Card>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  info: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[5], rowGap: space[1] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
