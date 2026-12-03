import {
  BookA,
  BookOpenText,
  CircleHelp,
  Columns3,
  Dna,
  Hammer,
  Headphones,
  Languages,
  ScanSearch,
  Sigma,
  Split,
  Waypoints,
  type LucideIcon,
} from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { RichText } from '@/components/rich';
import { Button, PressableScale, Text, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { iconStroke, radius, space } from '@/theme/tokens';

import type { StudioKind } from '../kinds';
import { formatCitations, type Citation } from '../validate/common';

export const KIND_ICONS: Record<StudioKind, LucideIcon> = {
  guide: BookOpenText,
  formula_sheet: Sigma,
  glossary: BookA,
  faq: CircleHelp,
  mind_map: Waypoints,
  comparison: Columns3,
  audio: Headphones,
  translator: Languages,
  project: Hammer,
  reverse: ScanSearch,
  what_if: Split,
  dna: Dna,
};

/** Page references under a block, quiet. */
export function Cites({ list }: { list: readonly Citation[] }) {
  if (!list.length) return null;
  return (
    <Text variant="caption" tone="muted" selectable>
      {formatCitations(list)}
    </Text>
  );
}

/** A titled block inside an output. */
export function Block({ title, detail, children, action }: { title?: string; detail?: string; children: ReactNode; action?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.block, { backgroundColor: colors.surface, borderColor: colors.hairline }]}>
      {title || action ? (
        <View style={styles.blockHead}>
          <View style={{ flex: 1, gap: 2 }}>
            {title ? (
              <Text variant="title" accessibilityRole="header">
                {title}
              </Text>
            ) : null}
            {detail ? (
              <Text variant="caption" tone="muted">
                {detail}
              </Text>
            ) : null}
          </View>
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Markdown and LaTeX, selectable. */
export function Rich({ text, size }: { text: string; size?: 'sm' | 'md' }) {
  if (!text) return null;
  return <RichText text={text} selectable size={size === 'sm' ? 'small' : undefined} />;
}

/** A small pill toggle, used for filters and options. */
export function Chip({ label, selected, onPress, icon: Icon }: { label: string; selected?: boolean; onPress: () => void; icon?: LucideIcon }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      static
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={[
        styles.chip,
        { backgroundColor: selected ? colors.accentSoft : colors.raised, borderColor: selected ? colors.accent : colors.hairline },
      ]}
    >
      {Icon ? <Icon size={14} color={selected ? colors.accent : colors.textSecondary} strokeWidth={iconStroke} /> : null}
      <Text variant="label" tone={selected ? 'accent' : 'secondary'} numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

/**
 * Predict, then reveal: the answer stays hidden until the learner has
 * written a prediction (or explicitly says they do not know).
 */
export function PredictReveal({
  question,
  prediction,
  revealed,
  onPredict,
  onReveal,
  children,
  label = 'Your prediction',
}: {
  question: string;
  prediction: string;
  revealed: boolean;
  onPredict: (text: string) => void;
  onReveal: () => void;
  children: ReactNode;
  label?: string;
}) {
  const [draft, setDraft] = useState(prediction);
  const { colors } = useTheme();
  return (
    <View style={{ gap: space[3] }}>
      <Rich text={question} />
      {revealed ? (
        <>
          {prediction ? (
            <View style={[styles.prediction, { borderLeftColor: colors.hairlineStrong }]}>
              <Text variant="caption" tone="muted">
                {label}
              </Text>
              <Text variant="small" tone="secondary" selectable>
                {prediction}
              </Text>
            </View>
          ) : (
            <Text variant="caption" tone="muted">
              Revealed without a prediction.
            </Text>
          )}
          {children}
        </>
      ) : (
        <>
          <TextField label={label} value={draft} onChangeText={setDraft} multiline placeholder="Write what you expect and why" style={{ minHeight: 64 }} />
          <View style={styles.row}>
            <Button
              label="Reveal"
              variant="primary"
              size="sm"
              disabled={!draft.trim()}
              onPress={() => {
                onPredict(draft.trim());
                onReveal();
              }}
            />
            <Button
              label="I don't know yet"
              variant="ghost"
              size="sm"
              onPress={() => {
                onPredict('');
                onReveal();
              }}
            />
          </View>
        </>
      )}
    </View>
  );
}

export function Bullets({ items }: { items: readonly string[] }) {
  if (!items.length) return null;
  return (
    <View style={{ gap: space[1] }}>
      {items.map((it, i) => (
        <View key={i} style={styles.bullet}>
          <Text variant="body" tone="muted">
            ·
          </Text>
          <View style={{ flex: 1 }}>
            <Rich text={it} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: space[5], gap: space[3] },
  blockHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1] + 2,
    minHeight: 34,
    paddingHorizontal: space[3],
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  prediction: { borderLeftWidth: 2, paddingLeft: space[3], gap: 2 },
  row: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },
  bullet: { flexDirection: 'row', gap: space[2] },
});
