import { useRouter } from 'expo-router';
import { AlertTriangle, BookOpen, NotebookPen, Square, X } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { RichText } from '@/components/rich';
import { IconButton, PressableScale, Text } from '@/components/ui';
import type { Suggestion } from '@/database/repositories/suggestions';
import { citationTarget, mapCitations, parseRefs, refLabel, type SourceRef } from '@/features/sources/citations';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { askAction } from './actions';
import { scopeLabel } from './layer';
import { stopAsk, useAskStore } from './run';

const STRATEGY_LABELS: Record<string, string> = {
  full: 'whole scope sent',
  cache: 'whole scope, reused',
  rag: 'best matching passages',
  images: 'page images',
  none: 'no other material',
};

/**
 * One Ask Emerald answer or live note. Citations are chips that open the
 * cited page; numbers the answer cites that were never sent are flagged
 * instead of being linked.
 */
export function SuggestionCard({
  suggestion,
  n,
  active,
  onPress,
  onDismiss,
  onOpenRef,
}: {
  suggestion: Suggestion;
  n: number | null;
  active?: boolean;
  onPress?: () => void;
  onDismiss: () => void;
  /** Handles a citation inside the open notebook (scroll instead of navigating); return true when handled. */
  onOpenRef?: (ref: SourceRef) => boolean;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const live = useAskStore((s) => s.streaming[suggestion.id]);
  const refs = parseRefs(suggestion.refs);
  const body = live?.text ?? suggestion.body;
  const working = !!live || suggestion.status === 'pending' || suggestion.status === 'streaming';
  const citations = working ? null : mapCitations(body, refs);
  const action = suggestion.origin === 'live' ? null : askAction(suggestion.action);
  const label = scopeLabel({ scope: suggestion.scope, origin: suggestion.origin, pageNumber: suggestion.pageIndex != null ? suggestion.pageIndex + 1 : null });

  const open = (ref: SourceRef) => {
    if (onOpenRef?.(ref)) return;
    router.push(citationTarget(ref));
  };

  return (
    <PressableScale
      static
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `Suggestion ${n ?? ''}, ${label}` : undefined}
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: active ? colors.accent : colors.hairline },
      ]}
    >
      <View style={styles.head}>
        {n != null ? (
          <View style={[styles.badge, { borderColor: suggestion.status === 'error' ? colors.danger : colors.accent }]}>
            <Text variant="caption" tone={suggestion.status === 'error' ? 'danger' : 'accent'}>
              {n}
            </Text>
          </View>
        ) : null}
        <View style={styles.headText}>
          <Text variant="label" numberOfLines={1}>
            {action ? action.label : 'Live check'}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {label}
            {suggestion.strategy && STRATEGY_LABELS[suggestion.strategy] ? ` · ${STRATEGY_LABELS[suggestion.strategy]}` : ''}
          </Text>
        </View>
        {working ? (
          <IconButton icon={Square} label="Stop" size={32} onPress={() => stopAsk(suggestion.id)} />
        ) : null}
        <IconButton icon={X} label="Dismiss" size={32} onPress={onDismiss} />
      </View>

      {suggestion.question ? (
        <Text variant="small" tone="secondary">
          {suggestion.question}
        </Text>
      ) : null}

      {body.trim() ? (
        <RichText text={body} streaming={working} size="small" selectable={!working} />
      ) : working ? (
        <Text variant="small" tone="muted">
          {live?.phase === 'streaming' ? 'Writing…' : 'Gathering material…'}
        </Text>
      ) : null}

      {suggestion.status === 'error' ? (
        <Text variant="small" tone="danger">
          {suggestion.error ?? 'The answer failed.'}
        </Text>
      ) : suggestion.status === 'stopped' ? (
        <Text variant="caption" tone="muted">
          Stopped
        </Text>
      ) : null}

      {citations && (citations.cited.length || citations.unknown.length) ? (
        <View style={styles.cites}>
          {citations.cited.map((ref) => (
            <PressableScale
              key={ref.n}
              accessibilityRole="link"
              accessibilityLabel={`Open source ${ref.n}: ${refLabel(ref, 60)}`}
              onPress={() => open(ref)}
              style={[styles.chip, { backgroundColor: colors.raised, borderColor: colors.hairline }]}
            >
              {ref.kind === 'document' ? <BookOpen size={12} color={colors.textSecondary} /> : <NotebookPen size={12} color={colors.textSecondary} />}
              <Text variant="caption" tone="secondary" numberOfLines={1}>
                [{ref.n}] {refLabel(ref)}
                {ref.reliability === 'ai' ? ' · AI reading' : ''}
              </Text>
            </PressableScale>
          ))}
          {citations.unknown.length ? (
            <View style={[styles.chip, { backgroundColor: colors.dangerSoft, borderColor: 'transparent' }]}>
              <AlertTriangle size={12} color={colors.danger} />
              <Text variant="caption" tone="danger">
                Cites {citations.unknown.map((x) => `[${x}]`).join(' ')}, which was not in the material
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[3], gap: space[2] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  headText: { flex: 1, minWidth: 0 },
  badge: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  cites: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space[2],
    paddingVertical: 4,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: '100%',
  },
});
