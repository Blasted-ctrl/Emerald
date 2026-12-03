import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';

import { BADGE_SIZE, type PageMarker } from './layer';

/**
 * Ask Emerald answers on a page: a faint outline around what was asked
 * about and a numbered badge matching the card in the Ask panel. Drawn over
 * the ink in its own layer; it never changes the ink.
 */
export function SuggestionLayer({ markers }: { markers: readonly PageMarker[] }) {
  const { colors } = useTheme();
  return (
    <>
      {markers.map((m) => {
        const tint = m.failed ? colors.danger : colors.accent;
        return (
          <View key={m.id} pointerEvents="none" style={StyleSheet.absoluteFill}>
            <View
              style={[
                styles.box,
                {
                  left: m.box.x,
                  top: m.box.y,
                  width: m.box.width,
                  height: m.box.height,
                  borderColor: tint,
                  borderStyle: m.live ? 'dotted' : 'dashed',
                  opacity: m.active ? 0.95 : 0.5,
                },
              ]}
            />
            <View
              style={[
                styles.badge,
                {
                  left: m.badge.x,
                  top: m.badge.y,
                  backgroundColor: m.active ? tint : colors.raised,
                  borderColor: tint,
                },
              ]}
            >
              <Text variant="caption" style={{ color: m.active ? colors.onPrimary : tint, fontVariant: ['tabular-nums'] }}>
                {m.n}
              </Text>
            </View>
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', borderWidth: 1.5, borderRadius: 6 },
  badge: {
    position: 'absolute',
    width: BADGE_SIZE,
    height: BADGE_SIZE,
    borderRadius: BADGE_SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
