import { Sparkles, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { Button, IconButton, PressableScale, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { suggestionsRepo, type Anchor, type Suggestion } from '@/database/repositories/suggestions';
import type { SourceRef } from '@/features/sources/citations';
import { mutate } from '@/stores/dataStore';
import { showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { ASK_ACTIONS, askAction, type AskActionId } from './actions';
import { numberSuggestions } from './layer';
import type { AskScope } from './prepare';
import { startAsk } from './run';
import { SuggestionCard } from './SuggestionCard';

export type CapturedSelection = { pageIndex: number; pageId: string; anchor: Anchor };

type ScopeChoice = 'selection' | 'page' | 'notebook';

/** Dismiss with an undo, shared by the panel and the folder screen. */
export async function dismissSuggestion(id: string) {
  try {
    await mutate(['suggestions'], () => suggestionsRepo.dismiss(db(), id));
    showToast({
      message: 'Suggestion dismissed',
      actionLabel: 'Undo',
      onAction: () => void mutate(['suggestions'], () => suggestionsRepo.restore(db(), id)).catch(showError),
    });
  } catch (e) {
    showError(e);
  }
}

/** Action chips: what Ask Emerald should do. */
export function ActionPicker({ value, onChange, exclude = [] }: { value: AskActionId; onChange: (id: AskActionId) => void; exclude?: readonly AskActionId[] }) {
  const { colors } = useTheme();
  return (
    <View style={styles.actions} accessibilityRole="radiogroup" accessibilityLabel="What to do">
      {ASK_ACTIONS.filter((a) => !exclude.includes(a.id)).map((a) => {
        const selected = a.id === value;
        return (
          <PressableScale
            key={a.id}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${a.label}. ${a.hint}`}
            onPress={() => onChange(a.id)}
            style={[
              styles.action,
              { backgroundColor: selected ? colors.accentSoft : 'transparent', borderColor: selected ? colors.accent : colors.hairline },
            ]}
          >
            <Text variant="caption" tone={selected ? 'accent' : 'secondary'}>
              {a.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

/**
 * Ask Emerald beside a notebook: choose what to ask about (the lasso
 * selection, this page or the whole notebook), what to do, and an optional
 * question. Answers appear as numbered suggestions here and on the page.
 */
export function AskPanel({
  notebookId,
  currentPage,
  currentPageId,
  selection,
  suggestions,
  activeId,
  overlay,
  onActivate,
  onOpenRef,
  onClose,
}: {
  notebookId: string;
  currentPage: number;
  currentPageId: string | null;
  /** The lasso selection captured when the panel opened, if any. */
  selection: CapturedSelection | null;
  suggestions: readonly Suggestion[];
  activeId: string | null;
  overlay: boolean;
  onActivate: (s: Suggestion) => void;
  onOpenRef: (ref: SourceRef) => boolean;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const [scope, setScope] = useState<ScopeChoice>(selection ? 'selection' : 'page');
  const [actionId, setActionId] = useState<AskActionId>('explain');
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const numbers = useMemo(() => numberSuggestions(suggestions), [suggestions]);
  const ordered = useMemo(() => [...suggestions].sort((a, b) => b.createdAt - a.createdAt), [suggestions]);

  const options = [
    ...(selection ? [{ value: 'selection' as const, label: 'Selection' }] : []),
    { value: 'page' as const, label: 'This page' },
    { value: 'notebook' as const, label: 'Notebook' },
  ];
  const needsQuestion = actionId === 'question' && !question.trim();

  const ask = async () => {
    let target: AskScope;
    if (scope === 'selection' && selection) {
      target = { kind: 'selection', notebookId, pageId: selection.pageId, pageIndex: selection.pageIndex, anchor: selection.anchor };
    } else if (scope === 'page' && currentPageId) {
      target = { kind: 'page', notebookId, pageId: currentPageId, pageIndex: currentPage };
    } else {
      target = { kind: 'notebook', notebookId, currentPageIndex: currentPage };
    }
    setSending(true);
    try {
      await startAsk({ scope: target, action: askAction(actionId), question });
      setQuestion('');
    } catch (e) {
      showError(e);
    } finally {
      setSending(false);
    }
  };

  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: colors.background, borderLeftColor: colors.hairline },
        overlay && styles.panelOverlay,
      ]}
    >
      <View style={[styles.header, { borderBottomColor: colors.hairline }]}>
        <Sparkles size={16} color={colors.accent} />
        <Text variant="bodyMedium" style={styles.flex}>
          Ask Emerald
        </Text>
        <IconButton icon={X} label="Close Ask Emerald" size={36} onPress={onClose} />
      </View>
      <FlatList
        data={ordered}
        keyExtractor={(s) => s.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={styles.composer}>
            <SegmentedControl options={options} value={scope} onChange={setScope} accessibilityLabel="Ask about" />
            <ActionPicker value={actionId} onChange={setActionId} />
            <TextField
              label="Question"
              placeholder={actionId === 'question' ? 'What do you want to know?' : 'Optional: add detail'}
              value={question}
              onChangeText={setQuestion}
              multiline
              returnKeyType="send"
            />
            <Button
              label={sending ? 'Asking' : 'Ask'}
              icon={Sparkles}
              variant="primary"
              onPress={ask}
              loading={sending}
              disabled={sending || needsQuestion}
              block
            />
            <Text variant="caption" tone="muted">
              Answers appear here and beside your notes. Your ink is never changed.
            </Text>
          </View>
        }
        ListEmptyComponent={
          <Text variant="small" tone="muted" style={styles.empty}>
            No suggestions yet. Select ink with the lasso and press Ask, or ask about this page.
          </Text>
        }
        renderItem={({ item }) => (
          <SuggestionCard
            suggestion={item}
            n={numbers.get(item.id) ?? null}
            active={item.id === activeId}
            onPress={() => onActivate(item)}
            onDismiss={() => dismissSuggestion(item.id)}
            onOpenRef={onOpenRef}
          />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { width: 360, borderLeftWidth: StyleSheet.hairlineWidth },
  panelOverlay: { position: 'absolute', right: 0, top: 0, bottom: 0, left: 0, width: 'auto', zIndex: 6 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingLeft: space[4],
    paddingRight: space[2],
    paddingVertical: space[1],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  flex: { flex: 1 },
  list: { padding: space[3], gap: space[3] },
  composer: { gap: space[3], marginBottom: space[2] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  action: {
    paddingHorizontal: space[2],
    paddingVertical: space[1],
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  empty: { paddingVertical: space[2] },
});
