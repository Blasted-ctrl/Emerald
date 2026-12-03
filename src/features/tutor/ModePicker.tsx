import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { PressableScale, SegmentedControl, Text } from '@/components/ui';
import type { TutorMode } from '@/database/repositories/tutor';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { MODE_GROUPS, modeInfo, modesIn, type ModeGroup } from './prompts';

/**
 * Picks a tutor mode in two steps: a group (Learn, Practice, Check, Create),
 * then one of that group's modes, so twenty modes stay scannable. The group
 * follows the conversation's mode whenever the mode changes.
 */
export function ModePicker({ mode, onChange }: { mode: TutorMode; onChange: (mode: TutorMode) => void }) {
  const { colors } = useTheme();
  // The group being browsed, remembered only while the mode stays the same.
  const [browsing, setBrowsing] = useState<{ group: ModeGroup; mode: TutorMode } | null>(null);
  const group = browsing && browsing.mode === mode ? browsing.group : modeInfo(mode).group;
  const setGroup = (g: ModeGroup) => setBrowsing({ group: g, mode });

  return (
    <View style={styles.wrap}>
      <View style={styles.groups}>
        <SegmentedControl<ModeGroup>
          accessibilityLabel="Mode group"
          value={group}
          onChange={setGroup}
          options={MODE_GROUPS.map((g) => ({ value: g.id, label: g.label }))}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.modes} accessibilityRole="radiogroup" accessibilityLabel="Tutor mode">
        {modesIn(group).map((m) => {
          const on = m.mode === mode;
          return (
            <PressableScale
              key={m.mode}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityHint={m.hint}
              onPress={() => onChange(m.mode)}
              style={[styles.mode, { backgroundColor: on ? colors.accentSoft : colors.raised, borderColor: on ? colors.accent : colors.hairline }]}
            >
              <Text variant="label" tone={on ? 'accent' : 'secondary'}>
                {m.label}
              </Text>
            </PressableScale>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[2] },
  groups: { maxWidth: 520 },
  modes: { gap: space[2], paddingRight: space[4] },
  mode: { minHeight: 36, paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'center' },
});
