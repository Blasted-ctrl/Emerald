import { BookOpenCheck, FlaskConical, Layers, Sigma, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { Button, PressableScale, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { flashcardsRepo } from '@/database/repositories/flashcards';
import { formulasRepo } from '@/database/repositories/formulas';
import { labRepo } from '@/database/repositories/lab';
import { lessonsRepo } from '@/database/repositories/lessons';
import type { EmbedKind } from '@/database/repositories/pageEmbeds';
import { CATALOGUE } from '@/features/lab/catalogue';
import { useQuery } from '@/hooks/useQuery';
import { readableError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';

type Tab = 'lesson' | 'lab' | 'formula' | 'deck';
type Item = { kind: EmbedKind; id: string; title: string; detail: string; section?: string };

const TABS: { value: Tab; label: string }[] = [
  { value: 'lesson', label: 'Lesson' },
  { value: 'lab', label: 'Lab' },
  { value: 'formula', label: 'Formula' },
  { value: 'deck', label: 'Flashcards' },
];

const TAB_ICON: Record<Tab, LucideIcon> = { lesson: BookOpenCheck, lab: FlaskConical, formula: Sigma, deck: Layers };

async function loadItems(): Promise<Record<Tab, Item[]>> {
  const [lessons, saved, formulas, decks] = await Promise.all([
    lessonsRepo.list(db()),
    labRepo.listExperiments(db()),
    formulasRepo.list(db()),
    flashcardsRepo.listDecks(db()),
  ]);
  return {
    lesson: lessons.map((l) => ({ kind: 'lesson', id: l.id, title: l.title, detail: `${l.blockCount} block${l.blockCount === 1 ? '' : 's'}${l.conceptName ? ` · ${l.conceptName}` : ''}` })),
    lab: [
      ...saved.map<Item>((s) => ({ kind: 'lab_experiment', id: s.id, title: s.title, detail: 'Saved experiment', section: 'Your saved experiments' })),
      ...CATALOGUE.map<Item>((e) => ({ kind: 'lab_entry', id: e.id, title: e.title, detail: e.summary, section: 'Lab simulations' })),
    ],
    formula: formulas.map((f) => ({ kind: 'formula', id: f.id, title: f.name, detail: f.purpose || f.expression })),
    deck: decks.map((d) => ({ kind: 'flashcard_deck', id: d.id, title: d.name, detail: `${d.total} card${d.total === 1 ? '' : 's'}${d.courseName ? ` · ${d.courseName}` : ''}` })),
  };
}

const EMPTY: Record<Tab, string> = {
  lesson: 'No lessons yet. Create one from Practice → Lessons.',
  lab: '',
  formula: 'No formulas in the library yet.',
  deck: 'No flashcard decks yet.',
};

/** Chooses a lesson, Lab experiment, formula or deck to place on the current page. */
export function EmbedPicker({ onPick, onClose }: { onPick: (kind: EmbedKind, targetId: string) => Promise<void>; onClose: () => void }) {
  const { colors } = useTheme();
  const win = useWindowDimensions();
  const q = useQuery(loadItems, ['lessons', 'formulas', 'flashcards']);
  const [tab, setTab] = useState<Tab>('lesson');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const needle = query.trim().toLowerCase();
  const items = (q.data?.[tab] ?? []).filter((i) => !needle || i.title.toLowerCase().includes(needle) || i.detail.toLowerCase().includes(needle));
  const Icon = TAB_ICON[tab];

  const pick = async (item: Item) => {
    if (busy) return;
    setBusy(item.id);
    setError(null);
    try {
      await onPick(item.kind, item.id);
      onClose();
    } catch (e) {
      setError(readableError(e));
      setBusy(null);
    }
  };

  let lastSection: string | undefined;
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={[styles.scrim, { backgroundColor: colors.scrim }]}>
        <Pressable accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View accessibilityViewIsModal style={[styles.dialog, { maxHeight: win.height * 0.85, backgroundColor: colors.surface, borderColor: colors.hairlineStrong }]}>
          <Text variant="title" accessibilityRole="header">
            Place a block on this page
          </Text>
          <Text variant="small" tone="secondary">
            It appears as a card you can tap to open. Your ink is not changed.
          </Text>
          <SegmentedControl accessibilityLabel="Kind of block" value={tab} onChange={setTab} options={TABS} />
          <TextField label="Search" value={query} onChangeText={setQuery} placeholder="Filter by name" autoCorrect={false} />
          {error ? (
            <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 2 }}>
            {q.loading ? (
              <ActivityIndicator color={colors.primary} />
            ) : items.length ? (
              items.map((item) => {
                const header = item.section && item.section !== lastSection ? item.section : null;
                lastSection = item.section;
                return (
                  <View key={`${item.kind}:${item.id}`}>
                    {header ? (
                      <Text variant="caption" tone="muted" style={styles.section}>
                        {header}
                      </Text>
                    ) : null}
                    <PressableScale
                      static
                      accessibilityRole="button"
                      accessibilityLabel={`Place ${item.title}`}
                      disabled={!!busy}
                      onPress={() => pick(item)}
                      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
                    >
                      <Icon size={iconSize.md} color={colors.textSecondary} strokeWidth={iconStroke} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text variant="label" numberOfLines={1}>
                          {item.title}
                        </Text>
                        {item.detail ? (
                          <Text variant="caption" tone="muted" numberOfLines={1}>
                            {item.detail}
                          </Text>
                        ) : null}
                      </View>
                      {busy === item.id ? <ActivityIndicator size="small" color={colors.primary} /> : null}
                    </PressableScale>
                  </View>
                );
              })
            ) : (
              <Text variant="small" tone="muted" style={{ paddingVertical: space[3] }}>
                {needle ? 'Nothing matches.' : EMPTY[tab]}
              </Text>
            )}
          </ScrollView>
          <View style={styles.actions}>
            <Button label="Cancel" variant="ghost" onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[4] },
  dialog: { width: '100%', maxWidth: 520, gap: space[3], padding: space[5], borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[2], paddingHorizontal: space[2], borderRadius: radius.md, minHeight: 48 },
  section: { paddingTop: space[2], paddingHorizontal: space[2] },
  actions: { flexDirection: 'row', justifyContent: 'flex-end' },
});
