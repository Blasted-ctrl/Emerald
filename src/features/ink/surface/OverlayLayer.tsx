import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import type { SurfacePage } from './controller';

type Props = {
  pages: SurfacePage[];
  offsets: number[];
  visible: number[];
  tx: SharedValue<number>;
  ty: SharedValue<number>;
  scale: SharedValue<number>;
  render: (pageIndex: number) => ReactNode;
};

/**
 * Per-page content drawn in document space above the ink, under the same
 * transform as the canvas. Each page box is sized to the page, so children
 * position themselves in page coordinates. Touches pass through to the
 * surface; taps are reported by InkSurface instead.
 */
export function OverlayLayer({ pages, offsets, visible, tx, ty, scale, render }: Props) {
  const transform = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.layer, { transformOrigin: 'top left' }, transform]}
    >
      {visible.map((i) => {
        const page = pages[i]!;
        return (
          <View
            key={page.key}
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              top: offsets[i] ?? 0,
              width: page.width,
              height: page.height,
            }}
          >
            {render(i)}
          </View>
        );
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, overflow: 'visible' },
});
