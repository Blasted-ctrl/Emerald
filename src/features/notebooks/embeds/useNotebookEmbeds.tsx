import { useRouter } from 'expo-router';
import { ArrowDown, ArrowLeftRight, ArrowUp, ExternalLink, Trash2, type LucideIcon } from 'lucide-react-native';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import type { NotebookPage } from '@/database/repositories/notebooks';
import { EMBED_KIND_LABELS, pageEmbedsRepo, type EmbedKind, type PageEmbed } from '@/database/repositories/pageEmbeds';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';

import { EmbedPicker } from './EmbedPicker';
import { EMBED_HOTSPOT_PREFIX, embedHotspots, nudgeEmbed, placeEmbed, type Nudge } from './layout';

/**
 * Everything the notebook editor needs for embedded blocks: the cards per
 * page, their hotspots, a tap handler and the dialogs (picker and the card's
 * actions). Kept here so the editor only wires it in.
 */
export function useNotebookEmbeds(notebookId: string, pages: readonly NotebookPage[] | undefined) {
  const router = useRouter();
  const q = useQuery(() => pageEmbedsRepo.forNotebook(db(), notebookId), ['embeds', 'lessons', 'formulas', 'flashcards', 'notebooks'], [notebookId]);
  const [pickerPage, setPickerPage] = useState<string | null>(null);
  const [active, setActive] = useState<PageEmbed | null>(null);

  const embeds = q.data;
  const layout = useMemo(() => embedHotspots(embeds ?? [], new Map((pages ?? []).map((p, i) => [p.id, i]))), [embeds, pages]);

  /** Returns true when the hotspot was an embed (and handled). */
  const onTap = useCallback(
    (hotspotId: string) => {
      if (!hotspotId.startsWith(EMBED_HOTSPOT_PREFIX)) return false;
      const id = hotspotId.slice(EMBED_HOTSPOT_PREFIX.length);
      const e = embeds?.find((x) => x.id === id);
      if (e) setActive(e);
      return true;
    },
    [embeds],
  );

  const place = async (pageId: string, kind: EmbedKind, targetId: string) => {
    const page = pages?.find((p) => p.id === pageId);
    if (!page) throw new Error('That page no longer exists');
    const taken = (embeds ?? []).filter((e) => e.pageId === pageId);
    const box = placeEmbed(taken, page.width, page.height);
    await mutate(['embeds'], () => pageEmbedsRepo.create(db(), { notebookId, pageId, kind, targetId, ...box }));
    showToast({ message: 'Placed on the page. Tap the card to open it.' });
  };

  const open = (e: PageEmbed) => {
    if (e.missing) {
      showToast({ message: 'What this card pointed at no longer exists' });
      return;
    }
    switch (e.kind) {
      case 'lesson':
        router.push({ pathname: '/lessons/[id]', params: { id: e.targetId } });
        return;
      case 'lab_experiment':
        router.push({ pathname: '/lab/[id]', params: { id: e.labKind ?? 'saved', saved: e.targetId } });
        return;
      case 'lab_entry':
        router.push({ pathname: '/lab/[id]', params: { id: e.targetId } });
        return;
      case 'formula':
        router.push({ pathname: '/formulas', params: { id: e.targetId } });
        return;
      case 'flashcard_deck':
        router.push({ pathname: '/flashcards/[deckId]', params: { deckId: e.targetId } });
        return;
    }
  };

  const nudge = (tapped: PageEmbed, how: Nudge) => {
    // The sheet stays open between moves; start from the latest stored position.
    const e = embeds?.find((x) => x.id === tapped.id) ?? tapped;
    const page = pages?.find((p) => p.id === e.pageId);
    if (!page) return;
    const to = nudgeEmbed(e, how, page.width, page.height);
    mutate(['embeds'], () => pageEmbedsRepo.move(db(), e.id, to)).catch((err: unknown) => showError(err));
  };

  const element: ReactNode = (
    <>
      {pickerPage ? <EmbedPicker onPick={(kind, id) => place(pickerPage, kind, id)} onClose={() => setPickerPage(null)} /> : null}
      {active ? (
        <EmbedActions
          embed={active}
          onClose={() => setActive(null)}
          onOpen={() => open(active)}
          onNudge={(how) => nudge(active, how)}
          onRemove={() => mutate(['embeds'], () => pageEmbedsRepo.remove(db(), active.id)).catch((err: unknown) => showError(err))}
        />
      ) : null}
    </>
  );

  return {
    byPage: layout.byPage,
    hotspots: layout.hotspots,
    onTap,
    openPicker: (pageId: string) => setPickerPage(pageId),
    element,
  };
}

function EmbedActions({
  embed,
  onClose,
  onOpen,
  onNudge,
  onRemove,
}: {
  embed: PageEmbed;
  onClose: () => void;
  onOpen: () => void;
  onNudge: (how: Nudge) => void;
  onRemove: () => void;
}) {
  const { colors } = useTheme();
  const rows: { key: string; label: string; icon: LucideIcon; run: () => void; destructive?: boolean; keepOpen?: boolean }[] = [
    { key: 'open', label: embed.missing ? 'Open (no longer available)' : `Open ${EMBED_KIND_LABELS[embed.kind].toLowerCase()}`, icon: ExternalLink, run: onOpen },
    { key: 'up', label: 'Move up', icon: ArrowUp, run: () => onNudge('up'), keepOpen: true },
    { key: 'down', label: 'Move down', icon: ArrowDown, run: () => onNudge('down'), keepOpen: true },
    { key: 'side', label: 'Move to the other margin', icon: ArrowLeftRight, run: () => onNudge('side'), keepOpen: true },
    { key: 'remove', label: 'Remove from the page', icon: Trash2, run: onRemove, destructive: true },
  ];
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={[styles.scrim, { backgroundColor: colors.scrim }]}>
        <Pressable accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.hairlineStrong }]}>
          <Text variant="caption" tone="muted">
            {EMBED_KIND_LABELS[embed.kind]}
          </Text>
          <Text variant="title" numberOfLines={2}>
            {embed.missing ? 'No longer available' : embed.title}
          </Text>
          <View accessibilityRole="menu" style={{ gap: 2, marginTop: space[2] }}>
            {rows.map((r) => (
              <PressableScale
                key={r.key}
                static
                accessibilityRole="menuitem"
                accessibilityLabel={r.label}
                onPress={() => {
                  if (!r.keepOpen) onClose();
                  r.run();
                }}
                style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
              >
                <r.icon size={iconSize.sm} color={r.destructive ? colors.danger : colors.textSecondary} strokeWidth={iconStroke} />
                <Text variant="label" tone={r.destructive ? 'danger' : 'primary'}>
                  {r.label}
                </Text>
              </PressableScale>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[4] },
  sheet: { width: '100%', maxWidth: 360, gap: space[1], padding: space[5], borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 44, paddingHorizontal: space[2], borderRadius: radius.md },
});
