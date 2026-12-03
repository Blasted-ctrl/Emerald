import { Canvas, DashPathEffect, Path, Skia, type SkPath } from '@shopify/react-native-skia';
import { Maximize, ZoomIn, ZoomOut } from 'lucide-react-native';
import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { IconButton, Text } from '@/components/ui';
import type { Palette } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { fitAspect, formatNumber, panViewport, ticks, zoomViewport, type Viewport } from '../engines/plot';

export type PlotTone = 'accent' | 'text' | 'secondary' | 'muted' | 'faint' | 'positive' | 'warning' | 'danger';

/** Everything a plot can draw, in world coordinates. Flat arrays: [x, y, x, y, ...]. */
export type PlotLayer =
  | { kind: 'line'; points: readonly number[]; tone: PlotTone; width?: number; dashed?: boolean }
  | { kind: 'segments'; segments: readonly number[]; tone: PlotTone; width?: number; arrows?: boolean }
  | { kind: 'dots'; points: readonly number[]; tone: PlotTone; radius?: number }
  /** A closed polygon filled with a translucent tone, e.g. the area under a product. */
  | { kind: 'area'; points: readonly number[]; tone: PlotTone; opacity?: number }
  | { kind: 'label'; x: number; y: number; text: string; tone: PlotTone };

export function toneColor(colors: Palette, tone: PlotTone): string {
  switch (tone) {
    case 'accent':
      return colors.accent;
    case 'text':
      return colors.text;
    case 'secondary':
      return colors.textSecondary;
    case 'muted':
      return colors.textMuted;
    case 'faint':
      return colors.chartMuted;
    case 'positive':
      return colors.positive;
    case 'warning':
      return colors.warning;
    case 'danger':
      return colors.danger;
  }
}

/** Pixel coordinates are clamped so a point far off screen cannot overflow Skia. */
const LIMIT = 1e5;
const clampPx = (v: number) => Math.max(-LIMIT, Math.min(LIMIT, v));

type Mapper = { x: (wx: number) => number; y: (wy: number) => number };

function mapper(v: Viewport, w: number, h: number): Mapper {
  const sx = w / (v.xMax - v.xMin);
  const sy = h / (v.yMax - v.yMin);
  return { x: (wx) => clampPx((wx - v.xMin) * sx), y: (wy) => clampPx(h - (wy - v.yMin) * sy) };
}

function linePath(points: readonly number[], m: Mapper): SkPath {
  const b = Skia.PathBuilder.Make();
  let pen = false;
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i]!;
    const y = points[i + 1]!;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      pen = false;
      continue;
    }
    if (pen) b.lineTo(m.x(x), m.y(y));
    else b.moveTo(m.x(x), m.y(y));
    pen = true;
  }
  return b.build();
}

function segmentsPath(segs: readonly number[], m: Mapper, arrows: boolean): SkPath {
  const b = Skia.PathBuilder.Make();
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const x1 = m.x(segs[i]!);
    const y1 = m.y(segs[i + 1]!);
    const x2 = m.x(segs[i + 2]!);
    const y2 = m.y(segs[i + 3]!);
    if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
    b.moveTo(x1, y1).lineTo(x2, y2);
    if (arrows) {
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 2) continue;
      const head = Math.min(7, len * 0.4);
      const ux = (x2 - x1) / len;
      const uy = (y2 - y1) / len;
      // Two strokes at +-28 degrees from the shaft.
      const c = Math.cos(0.5);
      const s = Math.sin(0.5);
      b.moveTo(x2, y2).lineTo(x2 - head * (ux * c - uy * s), y2 - head * (uy * c + ux * s));
      b.moveTo(x2, y2).lineTo(x2 - head * (ux * c + uy * s), y2 - head * (uy * c - ux * s));
    }
  }
  return b.build();
}

function areaPath(points: readonly number[], m: Mapper): SkPath {
  const b = Skia.PathBuilder.Make();
  let pen = false;
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i]!;
    const y = points[i + 1]!;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (pen) b.lineTo(m.x(x), m.y(y));
    else b.moveTo(m.x(x), m.y(y));
    pen = true;
  }
  if (pen) b.close();
  return b.build();
}

function dotsPath(points: readonly number[], m: Mapper, r: number): SkPath {
  const b = Skia.PathBuilder.Make();
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i]!;
    const y = points[i + 1]!;
    if (Number.isFinite(x) && Number.isFinite(y)) b.addCircle(m.x(x), m.y(y), r);
  }
  return b.build();
}

export type PlotCanvasProps = {
  viewport: Viewport;
  /** Enables drag to pan, pinch to zoom and the zoom buttons. */
  onViewportChange?: Dispatch<SetStateAction<Viewport>>;
  /** Restores the starting view. */
  onResetView?: () => void;
  height: number;
  layers: readonly PlotLayer[];
  /** Tap in world coordinates. */
  onTap?: (x: number, y: number) => void;
  xLabel?: string;
  yLabel?: string;
  /** Keep one world unit the same length on both axes. */
  equalAspect?: boolean;
  /** Tick label text, e.g. powers of ten on a log-frequency axis plotted as log10 f. */
  formatX?: (v: number) => string;
  formatY?: (v: number) => string;
  /** Draw only the axes: the result is hidden until a prediction is made. */
  hidden?: boolean;
  hiddenMessage?: string;
  accessibilityLabel: string;
};

const Y_LABEL_W = 44;
const defaultFormat = (v: number) => formatNumber(v, 3);
const X_LABEL_H = 20;

/**
 * 2D plot on a Skia canvas: grid, axes, tick labels (native mono text so
 * figures line up), and trusted layers. Only the layer kinds above can be
 * drawn; there is no way to pass drawing code in.
 */
export function PlotCanvas({
  viewport,
  onViewportChange,
  onResetView,
  height,
  layers,
  onTap,
  xLabel,
  yLabel,
  equalAspect,
  formatX = defaultFormat,
  formatY = defaultFormat,
  hidden,
  hiddenMessage,
  accessibilityLabel,
}: PlotCanvasProps) {
  const { colors } = useTheme();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const plotW = Math.max(0, size.w - Y_LABEL_W);
  const plotH = Math.max(0, height - X_LABEL_H);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w === size.w && height === size.h) return;
    setSize({ w, h: height });
    if (equalAspect && onViewportChange) onViewportChange((v) => fitAspect(v, w - Y_LABEL_W, height - X_LABEL_H));
  };

  const v = viewport;
  const m = useMemo(() => mapper(v, plotW, plotH), [v, plotW, plotH]);
  const xTicks = useMemo(() => ticks(v.xMin, v.xMax, Math.max(3, Math.round(plotW / 90))), [v.xMin, v.xMax, plotW]);
  const yTicks = useMemo(() => ticks(v.yMin, v.yMax, Math.max(3, Math.round(plotH / 60))), [v.yMin, v.yMax, plotH]);

  const grid = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    for (const t of xTicks) b.moveTo(m.x(t), 0).lineTo(m.x(t), plotH);
    for (const t of yTicks) b.moveTo(0, m.y(t)).lineTo(plotW, m.y(t));
    return b.build();
  }, [xTicks, yTicks, m, plotW, plotH]);

  const axes = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    if (v.xMin <= 0 && v.xMax >= 0) b.moveTo(m.x(0), 0).lineTo(m.x(0), plotH);
    if (v.yMin <= 0 && v.yMax >= 0) b.moveTo(0, m.y(0)).lineTo(plotW, m.y(0));
    return b.build();
  }, [v, m, plotW, plotH]);

  const drawn = useMemo(
    () =>
      hidden
        ? []
        : layers.flatMap((l, i) => {
            if (l.kind === 'label') return [];
            const color = toneColor(colors, l.tone);
            if (l.kind === 'line') return [{ key: i, path: linePath(l.points, m), color, width: l.width ?? 2, dashed: !!l.dashed, fill: false, opacity: 1 }];
            if (l.kind === 'segments') return [{ key: i, path: segmentsPath(l.segments, m, !!l.arrows), color, width: l.width ?? 1.25, dashed: false, fill: false, opacity: 1 }];
            if (l.kind === 'area') return [{ key: i, path: areaPath(l.points, m), color, width: 0, dashed: false, fill: true, opacity: l.opacity ?? 0.25 }];
            return [{ key: i, path: dotsPath(l.points, m, l.radius ?? 4), color, width: 0, dashed: false, fill: true, opacity: 1 }];
          }),
    [hidden, layers, m, colors],
  );

  const labels = hidden ? [] : layers.filter((l): l is Extract<PlotLayer, { kind: 'label' }> => l.kind === 'label');

  const interactive = !!onViewportChange;
  const pxToWorld = (px: number, py: number): [number, number] => [
    v.xMin + (px / plotW) * (v.xMax - v.xMin),
    v.yMax - (py / plotH) * (v.yMax - v.yMin),
  ];

  const pan = Gesture.Pan()
    .runOnJS(true)
    .enabled(interactive)
    .minDistance(6)
    .maxPointers(2)
    .onChange((e) => {
      if (!onViewportChange || !plotW || !plotH) return;
      onViewportChange((cur) =>
        panViewport(cur, (-e.changeX * (cur.xMax - cur.xMin)) / plotW, (e.changeY * (cur.yMax - cur.yMin)) / plotH),
      );
    });
  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .enabled(interactive)
    .onChange((e) => {
      if (!onViewportChange || !plotW || !plotH || !(e.scaleChange > 0)) return;
      onViewportChange((cur) => {
        const cx = cur.xMin + (e.focalX / plotW) * (cur.xMax - cur.xMin);
        const cy = cur.yMax - (e.focalY / plotH) * (cur.yMax - cur.yMin);
        return zoomViewport(cur, 1 / e.scaleChange, cx, cy);
      });
    });
  const tap = Gesture.Tap()
    .runOnJS(true)
    .enabled(!!onTap && !hidden)
    .onEnd((e, success) => {
      if (!success || !onTap) return;
      const [x, y] = pxToWorld(e.x, e.y);
      onTap(x, y);
    });
  const gesture = Gesture.Race(tap, Gesture.Simultaneous(pan, pinch));

  const zoom = (f: number) => onViewportChange?.((cur) => zoomViewport(cur, f, (cur.xMin + cur.xMax) / 2, (cur.yMin + cur.yMax) / 2));

  return (
    <View onLayout={onLayout} style={{ height }} accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel}>
      {size.w > 0 ? (
        <View style={styles.row}>
          <View style={{ width: Y_LABEL_W, height: plotH }} pointerEvents="none">
            {yTicks.map((t) => (
              <Text
                key={`y${t}`}
                variant="mono"
                tone="muted"
                tabular
                numberOfLines={1}
                style={[styles.yTick, { top: Math.min(plotH - 14, Math.max(0, m.y(t) - 8)) }]}
              >
                {formatY(t)}
              </Text>
            ))}
          </View>
          <View>
            <GestureDetector gesture={gesture}>
              <View
                collapsable={false}
                style={[styles.plot, { width: plotW, height: plotH, borderColor: colors.hairline, backgroundColor: colors.surface }]}
              >
                <Canvas style={{ width: plotW, height: plotH }}>
                  <Path path={grid} color={colors.chartGrid} style="stroke" strokeWidth={1} />
                  <Path path={axes} color={colors.hairlineStrong} style="stroke" strokeWidth={1.25} />
                  {drawn.map((d) => (
                    <Path
                      key={d.key}
                      path={d.path}
                      color={d.color}
                      style={d.fill ? 'fill' : 'stroke'}
                      strokeWidth={d.width}
                      strokeJoin="round"
                      strokeCap="round"
                      opacity={d.opacity}
                    >
                      {d.dashed ? <DashPathEffect intervals={[6, 5]} /> : null}
                    </Path>
                  ))}
                </Canvas>
                {labels.map((l, i) => (
                  <Text
                    key={`l${i}`}
                    variant="mono"
                    numberOfLines={1}
                    pointerEvents="none"
                    style={[styles.label, { left: m.x(l.x) + 6, top: m.y(l.y) - 18, color: toneColor(colors, l.tone) }]}
                  >
                    {l.text}
                  </Text>
                ))}
                {hidden ? (
                  <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
                    <Text variant="small" tone="secondary" align="center" style={{ maxWidth: 280 }}>
                      {hiddenMessage ?? 'Record your prediction, then run to see the result.'}
                    </Text>
                  </View>
                ) : null}
                {yLabel ? (
                  <Text variant="caption" tone="muted" style={styles.yTitle} pointerEvents="none">
                    {yLabel}
                  </Text>
                ) : null}
                {interactive ? (
                  <View style={[styles.zoom, { backgroundColor: colors.surface, borderColor: colors.hairline }]}>
                    <IconButton icon={ZoomIn} label="Zoom in" size={36} onPress={() => zoom(0.8)} />
                    <IconButton icon={ZoomOut} label="Zoom out" size={36} onPress={() => zoom(1.25)} />
                    {onResetView ? (
                      <IconButton
                        icon={Maximize}
                        label="Reset view"
                        size={36}
                        onPress={() => {
                          onResetView();
                          // Queued after the reset, so it refits the restored view.
                          if (equalAspect) onViewportChange?.((cur) => fitAspect(cur, plotW, plotH));
                        }}
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
            </GestureDetector>
            <View style={{ height: X_LABEL_H, width: plotW }} pointerEvents="none">
              {/* The axis title sits at the right end, so ticks that would run into it are left out. */}
              {xTicks.filter((t) => !xLabel || m.x(t) < plotW - 64).map((t) => (
                <Text
                  key={`x${t}`}
                  variant="mono"
                  tone="muted"
                  tabular
                  numberOfLines={1}
                  style={[styles.xTick, { left: Math.min(plotW - 40, Math.max(0, m.x(t) - 20)) }]}
                >
                  {formatX(t)}
                </Text>
              ))}
              {xLabel ? (
                <Text variant="caption" tone="muted" style={styles.xTitle}>
                  {xLabel}
                </Text>
              ) : null}
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  plot: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm, overflow: 'hidden' },
  yTick: { position: 'absolute', right: space[2], fontSize: 11 },
  xTick: { position: 'absolute', top: 3, width: 40, textAlign: 'center', fontSize: 11 },
  xTitle: { position: 'absolute', right: 0, top: 2 },
  yTitle: { position: 'absolute', left: space[2], top: space[1] },
  label: { position: 'absolute', fontSize: 11 },
  center: { alignItems: 'center', justifyContent: 'center', padding: space[6] },
  zoom: {
    position: 'absolute',
    right: space[2],
    top: space[2],
    flexDirection: 'row',
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
