import { useRouter } from 'expo-router';
import { GraduationCap, Layers, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Divider, EmptyState, Meta, PressableScale, SectionHeader, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { flashcardsRepo, type Deck } from '@/database/repositories/flashcards';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';
import type { ID } from '@/types/models';

import { plural } from './format';

/** Compact deck list for a course workspace, with inline deck creation. */
export function CourseDecks({ courseId }: { courseId: ID }) {
  const router = useRouter();
  const minute = useNow(60_000);
  const { data, error } = useQuery(() => flashcardsRepo.listDecks(db(), { courseId }, Date.now()), ['flashcards'], [courseId, minute]);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);


  const create = async () => {
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      await mutate(['flashcards'], () => flashcardsRepo.createDeck(db(), { name, courseId }));
      setName('');
      setCreating(false);
    } catch (e) {
      showError(e, 'The deck could not be created');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card style={{ gap: space[2] }}>
      <SectionHeader
        title="Flashcards"
        detail={data?.length ? plural(data.length, 'deck') : undefined}
        style={{ marginBottom: 0 }}
        action={
          <View style={styles.actions}>
            {!creating ? <Button label="New deck" icon={Plus} size="sm" onPress={() => setCreating(true)} /> : null}
          </View>
        }
      />
      {creating ? (
        <View style={styles.form}>
          <TextField
            label="Deck name"
            value={name}
            onChangeText={setName}
            placeholder="Chapter 4: Frequency response"
            autoFocus
            maxLength={160}
            returnKeyType="done"
            onSubmitEditing={create}
            containerStyle={{ flex: 1 }}
          />
          <View style={styles.formActions}>
            <Button label="Cancel" variant="ghost" onPress={() => setCreating(false)} />
            <Button label="Create" variant="primary" loading={saving} disabled={!name.trim()} onPress={create} />
          </View>
        </View>
      ) : null}
      {error ? (
        <Text variant="small" tone="danger">
          {error.message}
        </Text>
      ) : data?.length ? (
        <View>
          {data.map((d, i) => (
            <View key={d.id}>
              {i > 0 ? <Divider /> : null}
              <DeckRow deck={d} onPress={() => router.push(`/flashcards/${d.id}`)} onStudy={() => router.push(`/flashcards/study?deck=${d.id}`)} />
            </View>
          ))}
        </View>
      ) : data && !creating ? (
        <EmptyState icon={Layers} title="No decks for this course" body="Decks you create here are filed under this course." compact />
      ) : null}
    </Card>
  );
}

function DeckRow({ deck, onPress, onStudy }: { deck: Deck; onPress: () => void; onStudy: () => void }) {
  const { colors } = useTheme();
  const ready = deck.due + deck.newToday;
  return (
    <PressableScale
      static
      accessibilityRole="button"
      accessibilityLabel={`${deck.name}, ${plural(deck.total, 'card')}, ${ready} to study`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="body" numberOfLines={1}>
          {deck.name}
        </Text>
        <Meta>
          {plural(deck.total, 'card')}  ·  {deck.total ? `${Math.round((deck.mastered / deck.total) * 100)}% mastered` : 'empty'}
        </Meta>
      </View>
      {ready ? (
        <Button label={`Study ${ready}`} icon={GraduationCap} size="sm" variant="primary" onPress={onStudy} />
      ) : (
        <Text variant="label" tone="muted">
          Nothing due
        </Text>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: space[2] },
  form: { gap: space[3], paddingBottom: space[2] },
  formActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56, paddingVertical: space[2] },
});
