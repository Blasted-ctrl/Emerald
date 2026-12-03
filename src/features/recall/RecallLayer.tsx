import { EyeOff, Trash } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, Line, Pattern, Rect } from 'react-native-svg';

import { Button, IconButton, Text } from '@/components/ui';
import type { RecallCover } from '@/database/repositories/recall';
import { GRADES, type Grade } from '@/features/flashcards/srs';
import { PAPER_TONES } from '@/features/ink/paper';
import { useSetting } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

/** Padding added around a lasso selection so the whole stroke width is hidden. */
export const COVER_PAD = 8;

/** Paper is always light, so cover text uses a fixed dark ink rather than the theme's text colour. */
const COVER_INK = '#33403A';

/**
 * Due within the next minute counts as due: the clock is read once a minute,
 * and a cover made a moment ago should be ready to practise straight away.
 */
export function isDue(c: RecallCover, now: number): boolean {
  return c.dueAt <= now + 60_000;
}

export function coverAt(covers: readonly RecallCover[], x: number, y: number): RecallCover | null {
  // Last created wins when covers overlap, matching draw order.
  for (let i = covers.length - 1; i >= 0; i--) {
    const c = covers[i]!;
    if (x >= c.x && x <= c.x + c.width && y >= c.y && y <= c.y + c.height) return c;
  }
  return null;
}

/**
 * Covers for one page, positioned in page coordinates. In practice mode they
 * are opaque paper-coloured blocks (the revealed one is shown as an outline);
 * while writing they are faint dashed outlines so their place is still visible.
 */
export function RecallLayer({
  covers,
  practising,
  revealed,
  now,
}: {
  covers: readonly RecallCover[];
  practising: boolean;
  revealed: ReadonlySet<string>;
  now: number;
}) {
  const { colors } = useTheme();
  const tone = PAPER_TONES[useSetting('paperTone')];
  return (
    <>
      {covers.map((c) => {
        const box = { left: c.x, top: c.y, width: c.width, height: c.height };
        if (!practising || revealed.has(c.id)) {
          return (
            <View
              key={c.id}
              style={[
                styles.cover,
                box,
                {
                  borderColor: colors.primary,
                  borderStyle: 'dashed',
                  opacity: practising ? 0.9 : 0.45,
                },
              ]}
            />
          );
        }
        const due = isDue(c, now);
        const small = c.height < 28 || c.width < 96;
        return (
          <View
            key={c.id}
            style={[
              styles.cover,
              styles.closed,
              box,
              { backgroundColor: tone.paper, borderColor: due ? colors.primary : tone.major },
            ]}
          >
            <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
              <Defs>
                <Pattern
                  id={`h-${c.id}`}
                  width={10}
                  height={10}
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <Line
                    x1={0}
                    y1={0}
                    x2={0}
                    y2={10}
                    stroke={due ? colors.primary : tone.major}
                    strokeWidth={3}
                    strokeOpacity={0.22}
                  />
                </Pattern>
              </Defs>
              <Rect x={0} y={0} width="100%" height="100%" fill={`url(#h-${c.id})`} />
            </Svg>
            {small ? null : (
              <View style={[styles.tag, { backgroundColor: tone.paper }]}>
                <Text variant="caption" style={{ color: COVER_INK }} numberOfLines={1}>
                  {c.label || 'Tap to reveal'}
                </Text>
              </View>
            )}
          </View>
        );
      })}
    </>
  );
}

/** Rating bar shown after a cover is revealed in practice mode. */
export function RecallRateBar({
  cover,
  onRate,
  onRemove,
}: {
  cover: RecallCover;
  onRate: (grade: Grade) => void;
  onRemove: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.bar, { backgroundColor: colors.surface, borderColor: colors.hairline }]}>
      <View style={styles.barText}>
        <Text variant="label">{cover.label || 'How well did you recall it?'}</Text>
        <Text variant="caption" tone="muted">
          {cover.reviews
            ? `Reviewed ${cover.reviews} ${cover.reviews === 1 ? 'time' : 'times'}`
            : 'First review'}
        </Text>
      </View>
      <View style={styles.grades}>
        {GRADES.map((g) => (
          <Button
            key={g.grade}
            size="sm"
            label={g.label}
            variant={g.grade === 3 ? 'primary' : 'secondary'}
            onPress={() => onRate(g.grade)}
          />
        ))}
        <IconButton
          icon={Trash}
          label="Remove this cover"
          tone="danger"
          size={36}
          onPress={onRemove}
        />
      </View>
    </View>
  );
}

/** Shown at the top of the page area while practising. */
export function RecallBanner({
  total,
  due,
  onExit,
}: {
  total: number;
  due: number;
  onExit: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.banner, { backgroundColor: colors.accentSoft, borderColor: colors.hairline }]}
    >
      <EyeOff size={16} color={colors.accent} strokeWidth={1.75} />
      <Text variant="label" style={{ color: colors.accent, flex: 1 }} numberOfLines={2}>
        {total === 0
          ? 'No covers yet. Lasso some ink while writing and choose Cover to hide it for practice.'
          : `Recall practice: ${due} of ${total} ${total === 1 ? 'cover' : 'covers'} due. Say it or write it elsewhere, then tap a cover to check.`}
      </Text>
      <Button size="sm" label="Done" onPress={onExit} />
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { position: 'absolute', borderWidth: 1.5, borderRadius: radius.sm },
  closed: { alignItems: 'center', justifyContent: 'center', padding: space[2], overflow: 'hidden' },
  tag: { paddingHorizontal: space[2], paddingVertical: 2, borderRadius: radius.xs },
  bar: {
    position: 'absolute',
    left: space[3],
    right: space[3],
    bottom: space[3],
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space[3],
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    zIndex: 6,
  },
  barText: { flexGrow: 1, flexShrink: 1, minWidth: 160, gap: 2 },
  grades: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    marginHorizontal: space[3],
    marginBottom: space[2],
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
