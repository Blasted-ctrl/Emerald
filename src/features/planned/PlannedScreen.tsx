import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Card, Screen, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';

export type PlannedScreenProps = {
  title: string;
  icon: LucideIcon;
  phase: number;
  summary: string;
  capabilities: string[];
  /** Real, already-stored data relevant to this area (e.g. counts). */
  status?: string;
};

/**
 * Shown for destinations whose feature is scheduled for a later milestone.
 * It states that plainly instead of rendering non-functional controls.
 */
export function PlannedScreen({ title, icon: Icon, phase, summary, capabilities, status }: PlannedScreenProps) {
  const { colors } = useTheme();
  return (
    <Screen title={title} subtitle={summary}>
      <Card style={styles.card}>
        <View style={styles.head}>
          <View style={[styles.icon, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
            <Icon size={iconSize.md} color={colors.textSecondary} strokeWidth={iconStroke} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="bodyMedium">Not built yet</Text>
            <Text variant="small" tone="secondary">
              Scheduled for Phase {phase} of the roadmap. Nothing on this page is interactive until then.
            </Text>
          </View>
        </View>
        <View style={[styles.list, { borderTopColor: colors.hairline }]}>
          {capabilities.map((c) => (
            <View key={c} style={styles.item}>
              <View style={[styles.bullet, { backgroundColor: colors.textMuted }]} />
              <Text variant="small" tone="secondary" style={{ flex: 1 }}>
                {c}
              </Text>
            </View>
          ))}
        </View>
        {status ? (
          <Text variant="mono" tone="muted" style={{ marginTop: space[2] }}>
            {status}
          </Text>
        ) : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { maxWidth: 640, gap: space[4] },
  head: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
  icon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { gap: space[2], borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[4] },
  item: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
  bullet: { width: 4, height: 4, borderRadius: 2, marginTop: 8 },
});
