import { useRouter, type Href } from 'expo-router';
import { ChevronRight, ClipboardCheck, EyeOff, Layers, RotateCcw, Target, type LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Card, Divider, PressableScale, SectionHeader, Text } from '@/components/ui';
import { questLabel, QUEST_TEMPLATES } from '@/features/progress/rules';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';

import type { NextStep, StepKind } from './nextStep';
import type { NextStepsData } from './queries';

const ICONS: Record<StepKind, LucideIcon> = {
  mistake: RotateCcw,
  review: Layers,
  recall: EyeOff,
  exam: ClipboardCheck,
  concept: Target,
};

function hrefOf(step: NextStep): Href {
  return (step.params ? { pathname: step.pathname, params: step.params } : step.pathname) as Href;
}

/**
 * The one thing Home suggests doing now, with the reason it was picked, a
 * couple of alternatives, and today's quests. Everything is computed from
 * stored records by planNextSteps.
 */
export function NextStepCard({ data }: { data: NextStepsData }) {
  const { colors } = useTheme();
  const router = useRouter();
  const [first, ...rest] = data.steps;
  const daily = data.quests.filter((q) => q.period === 'daily');

  return (
    <Card>
      <SectionHeader title="Next step" />
      {first ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`${first.title}. ${first.reason}`}
          onPress={() => router.push(hrefOf(first))}
          style={({ pressed }) => [styles.primary, { backgroundColor: pressed ? colors.raised : colors.accentSoft }]}
        >
          <StepIcon kind={first.kind} strong />
          <View style={{ flex: 1, gap: space[1] }}>
            <Text variant="bodyMedium">{first.title}</Text>
            <Text variant="small" tone="secondary">
              {first.reason}
            </Text>
          </View>
          <ChevronRight size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
        </PressableScale>
      ) : (
        <Text variant="small" tone="muted">
          Nothing is due. Suggestions appear when reviews come due, a mistake is ready to reassess, an exam is close, or a concept looks
          weak.
        </Text>
      )}

      {rest.slice(0, 2).map((s) => (
        <View key={s.key}>
          <Divider />
          <PressableScale
            static
            accessibilityRole="button"
            accessibilityLabel={`${s.title}. ${s.reason}`}
            onPress={() => router.push(hrefOf(s))}
            style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
          >
            <StepIcon kind={s.kind} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="body" numberOfLines={1}>
                {s.title}
              </Text>
              <Text variant="small" tone="secondary" numberOfLines={1}>
                {s.reason}
              </Text>
            </View>
            <ChevronRight size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
          </PressableScale>
        </View>
      ))}

      {daily.length ? (
        <View style={{ marginTop: space[5], gap: space[3] }}>
          <View style={styles.questHead}>
            <Text variant="label" tone="secondary" style={{ flex: 1 }}>
              Today&apos;s quests
            </Text>
            <PressableScale static accessibilityRole="link" onPress={() => router.push('/profile')} hitSlop={8}>
              <Text variant="small" tone="accent">
                All quests
              </Text>
            </PressableScale>
          </View>
          {daily.map((q) => {
            const done = q.status === 'completed' || q.progress >= q.target;
            const pct = Math.min(1, q.progress / Math.max(1, q.target));
            return (
              <View key={q.id} style={{ gap: space[2] }} accessible accessibilityLabel={`${questLabel(q.kind, q.target)}: ${q.progress} of ${q.target}`}>
                <View style={styles.questHead}>
                  <Text variant="small" numberOfLines={1} style={{ flex: 1 }} tone={done ? 'secondary' : undefined}>
                    {questLabel(q.kind, q.target)}
                  </Text>
                  <Text variant="mono" tone="muted" tabular>
                    {Math.min(q.progress, q.target)}/{q.target} {QUEST_TEMPLATES[q.kind].unit}
                  </Text>
                </View>
                <View style={[styles.track, { backgroundColor: colors.raised }]}>
                  <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: done ? colors.positive : colors.primary }]} />
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </Card>
  );
}

function StepIcon({ kind, strong }: { kind: StepKind; strong?: boolean }) {
  const { colors } = useTheme();
  const Icon = ICONS[kind];
  return (
    <View style={[styles.icon, { backgroundColor: strong ? colors.surface : colors.raised }]}>
      <Icon size={iconSize.sm} color={strong ? colors.accent : colors.textSecondary} strokeWidth={iconStroke} />
    </View>
  );
}

const styles = StyleSheet.create({
  primary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    padding: space[3],
    borderRadius: radius.md,
    marginBottom: space[2],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 52,
    paddingHorizontal: space[2],
    marginHorizontal: -space[2],
    borderRadius: radius.md,
  },
  icon: { width: 32, height: 32, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  questHead: { flexDirection: 'row', alignItems: 'baseline', gap: space[2] },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
});
