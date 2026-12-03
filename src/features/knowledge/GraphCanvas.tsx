import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, G, Line, Polygon, Text as SvgText } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { IconButton } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, radius, space } from '@/theme/tokens';

import { edgeSegment, hitTest, type EdgeType, type Level, type Point } from './model';
import { EDGE_STYLES, edgeColor, levelFill, ringOpacity } from './style';

export type GraphNode = {
  id: string;
  label: string;
  level: Level;
  uncertainty: number;
  hasEvidence: boolean;
  position: Point;
};

export type GraphEdge = { id: string; from: Point; to: Point; type: EdgeType; suggested: boolean };

export const NODE_RADIUS = 16;
const MIN_SCALE = 0.25;
const MAX_SCALE = 3;

const truncate = (s: string, n = 22) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Pan (one finger), pinch zoom and tap-to-select over an SVG drawing of the
 * graph. The drawing is laid out in graph units; a single transform maps it
 * to the screen, and taps are mapped back and hit-tested in JS.
 */
export function GraphCanvas({
  nodes,
  edges,
  size,
  selectedId,
  onSelect,
  accessibilityLabel,
}: {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  size: { width: number; height: number };
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  accessibilityLabel: string;
}) {
  const { colors } = useTheme();
  const [view, setView] = useState({ width: 0, height: 0 });
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const scale = useSharedValue(1);

  const fit = (animated: boolean) => {
    if (!view.width || !view.height) return;
    const s = Math.min(1.4, Math.max(MIN_SCALE, Math.min(view.width / size.width, view.height / size.height)));
    const x = (view.width - size.width * s) / 2;
    const y = (view.height - size.height * s) / 2;
    tx.set(animated ? withTiming(x, { duration: 220 }) : x);
    ty.set(animated ? withTiming(y, { duration: 220 }) : y);
    scale.set(animated ? withTiming(s, { duration: 220 }) : s);
  };

  // Refit when the canvas or the drawing changes size.
  useEffect(() => {
    if (!view.width || !view.height) return;
    const s = Math.min(1.4, Math.max(MIN_SCALE, Math.min(view.width / size.width, view.height / size.height)));
    tx.set((view.width - size.width * s) / 2);
    ty.set((view.height - size.height * s) / 2);
    scale.set(s);
  }, [view.width, view.height, size.width, size.height, tx, ty, scale]);

  const zoomBy = (factor: number) => {
    const s0 = scale.get();
    const s1 = Math.min(MAX_SCALE, Math.max(MIN_SCALE, s0 * factor));
    const cx = view.width / 2;
    const cy = view.height / 2;
    tx.set(withTiming(cx - (cx - tx.get()) * (s1 / s0), { duration: 180 }));
    ty.set(withTiming(cy - (cy - ty.get()) * (s1 / s0), { duration: 180 }));
    scale.set(withTiming(s1, { duration: 180 }));
  };

  const positions = new Map(nodes.map((n) => [n.id, n.position]));
  const handleTap = (gx: number, gy: number, s: number) => {
    // At least a 44-point target on screen, whatever the zoom.
    onSelect(hitTest(positions, gx, gy, Math.max(NODE_RADIUS + 6, 22 / s)));
  };

  const pan = usePanGesture({
    onUpdate: (e) => {
      'worklet';
      tx.set(tx.get() + e.changeX);
      ty.set(ty.get() + e.changeY);
    },
  });
  const pinch = usePinchGesture({
    onUpdate: (e) => {
      'worklet';
      const s0 = scale.get();
      const s1 = Math.min(MAX_SCALE, Math.max(MIN_SCALE, s0 * e.scaleChange));
      const k = s1 / s0;
      tx.set(e.focalX - (e.focalX - tx.get()) * k);
      ty.set(e.focalY - (e.focalY - ty.get()) * k);
      scale.set(s1);
    },
  });
  const tap = useTapGesture({
    onActivate: (e) => {
      'worklet';
      const s = scale.get();
      scheduleOnRN(handleTap, (e.x - tx.get()) / s, (e.y - ty.get()) / s, s);
    },
  });
  const gestures = useSimultaneousGestures(pan, pinch, tap);

  const drawing = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setView((v) => (v.width === width && v.height === height ? v : { width, height }));
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.surface, borderColor: colors.hairline }]} onLayout={onLayout}>
      <GestureDetector gesture={gestures}>
        <View style={StyleSheet.absoluteFill} collapsable={false} accessible accessibilityLabel={accessibilityLabel}>
          <Animated.View style={[styles.drawing, { width: size.width, height: size.height }, drawing]}>
            <Svg width={size.width} height={size.height}>
              <G>
                {edges.map((e) => {
                  const st = EDGE_STYLES[e.type];
                  const color = edgeColor(st.tone, colors);
                  const seg = edgeSegment(e.from, e.to, NODE_RADIUS + 4, st.arrow);
                  const opacity = e.suggested ? 0.4 : 0.9;
                  return (
                    <G key={e.id}>
                      <Line
                        x1={seg.x1}
                        y1={seg.y1}
                        x2={seg.x2}
                        y2={seg.y2}
                        stroke={color}
                        strokeWidth={st.width}
                        strokeDasharray={st.dash}
                        strokeOpacity={opacity}
                        strokeLinecap="round"
                      />
                      {seg.arrow ? <Polygon points={seg.arrow} fill={color} fillOpacity={opacity} /> : null}
                    </G>
                  );
                })}
              </G>
              <G>
                {nodes.map((n) => {
                  const fill = levelFill(n.level, colors);
                  const selected = n.id === selectedId;
                  return (
                    <G key={n.id}>
                      {selected ? <Circle cx={n.position.x} cy={n.position.y} r={NODE_RADIUS + 9} fill="none" stroke={colors.accent} strokeWidth={2.5} /> : null}
                      {n.hasEvidence ? (
                        <Circle cx={n.position.x} cy={n.position.y} r={NODE_RADIUS + 4} fill="none" stroke={colors.text} strokeOpacity={ringOpacity(n.uncertainty)} strokeWidth={2} />
                      ) : null}
                      <Circle cx={n.position.x} cy={n.position.y} r={NODE_RADIUS} fill={colors.surface} />
                      <Circle
                        cx={n.position.x}
                        cy={n.position.y}
                        r={NODE_RADIUS}
                        fill={fill.color}
                        fillOpacity={fill.opacity}
                        stroke={fill.stroke}
                        strokeOpacity={n.level === 'unexplored' ? 1 : 0.9}
                        strokeWidth={1.25}
                      />
                      <SvgText
                        x={n.position.x}
                        y={n.position.y + NODE_RADIUS + 18}
                        textAnchor="middle"
                        fontSize={12}
                        fontFamily={fontFamily.medium}
                        fill={selected ? colors.text : colors.textSecondary}
                      >
                        {truncate(n.label)}
                      </SvgText>
                    </G>
                  );
                })}
              </G>
            </Svg>
          </Animated.View>
        </View>
      </GestureDetector>
      <View style={[styles.zoom, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
        <IconButton icon={ZoomIn} label="Zoom in" onPress={() => zoomBy(1.3)} />
        <IconButton icon={ZoomOut} label="Zoom out" onPress={() => zoomBy(1 / 1.3)} />
        <IconButton icon={Maximize2} label="Fit the whole graph" onPress={() => fit(true)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', minHeight: 280 },
  drawing: { position: 'absolute', left: 0, top: 0, transformOrigin: 'left top' },
  zoom: {
    position: 'absolute',
    right: space[3],
    bottom: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 2,
    gap: 2,
  },
});
