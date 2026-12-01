import { useLocalSearchParams, useRouter } from 'expo-router';
import { Minus, Plus, Settings, Sparkles } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button, Card, EmptyState, FieldLabel, IconButton, Screen, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { flashcardsRepo, type Deck } from '@/database/repositories/flashcards';
import { MaterialNotice, MaterialPicker } from '@/features/material/MaterialPicker';
import { useQuery } from '@/hooks/useQuery';
import { isAbort } from '@/services/ai/client';
import { useAiConfigured } from '@/services/ai/connection';
import type { MaterialItem } from '@/services/ai/material';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { layout, radius, space } from '@/theme/tokens';

import { stageCardDrafts } from './drafts';
import { generateCards } from './generate';
import { CARD_STYLES, MAX_CARDS, MIN_CARDS, type CardStyle } from './generatePrompt';

export function GenerateScreen() {
  const { deckId } = useLocalSearchParams<{ deckId?: string }>();
  const { data, loading } = useQuery(async () => (deckId ? flashcardsRepo.getDeck(db(), deckId) : null), [], [deckId]);
  if (loading) return <Screen title="" back>{null}</Screen>;
  return <GenerateForm deck={data ?? null} />;
}

function GenerateForm({ deck }: { deck: Deck | null }) {
  const router = useRouter();
  const { colors } = useTheme();
  const configured = useAiConfigured();
  const [items, setItems] = useState<MaterialItem[]>([]);
  const [count, setCount] = useState(15);
  const [style, setStyle] = useState<CardStyle>('basic');
  const [focus, setFocus] = useState('');
  const [progress, setProgress] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  // Leaving the screen stops a running request.
  useEffect(() => () => controller.current?.abort(), []);

  const running = progress != null;
  const canGenerate = configured && !running && (items.length > 0 || focus.trim().length > 0);

  const generate = async () => {
    if (!canGenerate) return;
    const abort = new AbortController();
    controller.current = abort;
    setProgress('Preparing material');
    try {
      const drafts = await generateCards({ items, count, style, focus, signal: abort.signal, onProgress: setProgress });
      if (abort.signal.aborted) return;
      stageCardDrafts(drafts, { deckId: deck?.id, courseId: deck?.courseId ?? null });
      router.replace('/flashcards/drafts');
    } catch (e) {
      if (!isAbort(e) && !abort.signal.aborted) showError(e, 'Cards could not be generated');
    } finally {
      if (controller.current === abort) controller.current = null;
      setProgress(null);
    }
  };

  const cancel = () => controller.current?.abort();

  return (
    <Screen back title="Generate cards" subtitle={deck ? `For ${deck.name}` : undefined}>
      <View style={styles.column}>
        {!configured ? (
          <Card>
            <EmptyState
              icon={Settings}
              title="Connect the AI server in Settings"
              body="Card generation runs on your own Emerald AI server. Add its address and access token in Settings, then come back."
              action={<Button label="Open Settings" icon={Settings} variant="primary" onPress={() => router.push('/settings')} />}
              compact
            />
          </Card>
        ) : null}

        <Card style={{ gap: space[6] }}>
          <View style={{ gap: space[2] }}>
            <FieldLabel label="Material" hint="PDF pages, notebook pages or photos" />
            <MaterialPicker value={items} onChange={setItems} courseId={deck?.courseId ?? null} />
          </View>

          <View style={{ gap: space[2] }}>
            <FieldLabel label="Number of cards" />
            <View style={[styles.stepper, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
              <IconButton icon={Minus} label="Fewer cards" size={40} disabled={count <= MIN_CARDS} onPress={() => setCount((c) => Math.max(MIN_CARDS, c - 5))} />
              <Text variant="title" tabular align="center" style={{ minWidth: 48 }} accessibilityLiveRegion="polite">
                {count}
              </Text>
              <IconButton icon={Plus} label="More cards" size={40} disabled={count >= MAX_CARDS} onPress={() => setCount((c) => Math.min(MAX_CARDS, c + 5))} />
            </View>
          </View>

          <View style={{ gap: space[2] }}>
            <FieldLabel label="Card style" />
            <SegmentedControl options={CARD_STYLES} value={style} onChange={setStyle} accessibilityLabel="Card style" />
          </View>

          <TextField
            label="Focus"
            value={focus}
            onChangeText={setFocus}
            placeholder={items.length ? 'Optional, e.g. stability criteria and their proofs' : 'Without material, describe the topic'}
            helper={items.length ? undefined : 'With no material selected, cards are written from general knowledge of this topic.'}
            multiline
            style={{ minHeight: 72 }}
          />

          {items.length ? <MaterialNotice items={items} /> : null}

          <View style={styles.footer}>
            {running ? (
              <View style={styles.progress} accessibilityLiveRegion="polite">
                <ActivityIndicator size="small" color={colors.primary} />
                <Text variant="small" tone="secondary" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {progress}
                </Text>
              </View>
            ) : (
              <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                You review every card before anything is saved.
              </Text>
            )}
            {running ? <Button label="Stop" variant="ghost" onPress={cancel} /> : null}
            <Button label="Generate" icon={Sparkles} variant="primary" disabled={!canGenerate} loading={running} onPress={generate} />
          </View>
        </Card>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  column: { width: '100%', maxWidth: layout.formMaxWidth + 160, gap: space[5] },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space[2],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space[1],
  },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  progress: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2], minWidth: 160 },
});
