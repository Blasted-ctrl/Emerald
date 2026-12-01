import { StyleSheet, View } from 'react-native';

import { CourseTab, Meta, PressableScale, Text } from '@/components/ui';
import type { Deck } from '@/database/repositories/flashcards';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { plural } from './format';

/** Deck summary for grids: course tab, name, what is due and mastery. */
export function DeckTile({ deck, onPress }: { deck: Deck; onPress: () => void }) {
  const { colors } = useTheme();
  const ready = deck.due + deck.newToday;
  const mastery = deck.total ? deck.mastered / deck.total : 0;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${deck.name}, ${plural(deck.total, 'card')}, ${ready} to study`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? colors.raised : colors.surface, borderColor: colors.hairline }]}
    >
      <View style={styles.head}>
        <CourseTab color={deck.courseColor ?? colors.hairlineStrong} height={40} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="title" numberOfLines={2}>
            {deck.name}
          </Text>
          <Text variant="small" tone="secondary" numberOfLines={1}>
            {deck.courseName ?? 'No course'}
          </Text>
        </View>
      </View>
      <View style={styles.counts}>
        <Count value={deck.due} label="Due" emphasis={deck.due > 0} />
        <Count value={deck.newToday} label="New today" />
        <Count value={deck.total} label="Cards" />
      </View>
      <View style={[styles.foot, { borderTopColor: colors.hairline }]}>
        <View style={styles.footRow}>
          <Text variant="small" tone="secondary">
            Mastered
          </Text>
          <Meta>{deck.total ? `${Math.round(mastery * 100)}%` : 'No cards'}</Meta>
        </View>
        <View style={[styles.track, { backgroundColor: colors.raised }]}>
          <View style={[styles.fill, { width: `${mastery * 100}%`, backgroundColor: deck.courseColor ?? colors.primary }]} />
        </View>
      </View>
    </PressableScale>
  );
}

function Count({ value, label, emphasis }: { value: number; label: string; emphasis?: boolean }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text variant="heading" tone={emphasis ? 'accent' : value ? 'primary' : 'muted'} tabular>
        {value}
      </Text>
      <Text variant="caption" tone="muted" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space[5], gap: space[4] },
  head: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
  counts: { flexDirection: 'row', gap: space[3] },
  foot: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[4], gap: space[2] },
  footRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
});
