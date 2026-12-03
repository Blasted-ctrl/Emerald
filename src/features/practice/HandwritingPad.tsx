import { Canvas, Group, Path, Picture, Skia } from '@shopify/react-native-skia';
import { Eraser, Hand, PenLine, Trash2, Undo2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, GestureStateManager, PointerType, usePanGesture } from 'react-native-gesture-handler';
import { useDerivedValue, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { IconButton, Text } from '@/components/ui';
import { computeBBox, strokeHitsCircle } from '@/features/ink/geometry';
import { smoothPoint } from '@/features/ink/outline';
import { PAPER_COLORS } from '@/features/ink/paper';
import { inkPath, paperPicture, recordStrokes } from '@/features/ink/skia';
import { DEFAULT_PRESSURE, type InkStroke } from '@/features/ink/types';
import { useInkSettings } from '@/stores/inkSettingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { createId } from '@/utils/id';

import { encodeHandwriting, PAD_HEIGHT, PAD_INK_COLOR, PAD_INK_WIDTH, PAD_WIDTH, responseToStrokes } from './handwriting';
import type { HandwrittenResponse } from './model';

// Built on first render (not at import): the web preview loads Skia asynchronously.
const emptyPath = () => Skia.PathBuilder.Make().build();
const ERASE_RADIUS = 14;
const HISTORY = 50;

type Props = {
  initial: HandwrittenResponse | null;
  /** Receives the encoded response (null when empty) after every change. */
  onChange?: (response: string | null) => void;
  readOnly?: boolean;
  /** True while the pen is down, so a parent scroll view can stop scrolling. */
  onDrawingChange?: (drawing: boolean) => void;
  accessibilityLabel?: string;
};

/**
 * A writing box for handwritten answers. The S Pen (or a mouse) writes and
 * fingers scroll the page; with "write with finger" on, one finger writes.
 * Strokes are kept in page units (1000 wide) so they look the same at any
 * size and render identically for AI grading.
 */
export function HandwritingPad({ initial, onChange, readOnly = false, onDrawingChange, accessibilityLabel }: Props) {
  const { colors } = useTheme();
  const fingerDrawing = useInkSettings((s) => s.fingerDrawing);
  const [strokes, setStrokes] = useState<InkStroke[]>(() => responseToStrokes(initial));
  const [history, setHistory] = useState<InkStroke[][]>([]);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [width, setWidth] = useState(0);
  const [pendingClear, setPendingClear] = useState(0);

  const strokesRef = useRef(strokes);
  const erasing = useRef(false);

  const scaleSV = useSharedValue(1);
  const fingerSV = useSharedValue(fingerDrawing);
  const eraserSV = useSharedValue(false);
  const readOnlySV = useSharedValue(readOnly);
  const active = useSharedValue(false);
  const live = useSharedValue<number[]>([]);
  const lastX = useSharedValue(0);
  const lastY = useSharedValue(0);

  useEffect(() => fingerSV.set(fingerDrawing), [fingerDrawing, fingerSV]);
  useEffect(() => eraserSV.set(tool === 'eraser'), [tool, eraserSV]);
  useEffect(() => readOnlySV.set(readOnly), [readOnly, readOnlySV]);
  // Clear the live stroke only once the committed picture has rendered.
  useEffect(() => {
    if (pendingClear) live.set([]);
  }, [pendingClear, live]);

  const apply = useCallback(
    (next: InkStroke[], previous: InkStroke[] | null) => {
      strokesRef.current = next;
      setStrokes(next);
      if (previous) setHistory((h) => [...h.slice(-(HISTORY - 1)), previous]);
      onChange?.(encodeHandwriting(next));
    },
    [onChange],
  );

  const commit = useCallback(
    (points: number[]) => {
      const prev = strokesRef.current;
      const stroke: InkStroke = {
        id: createId(),
        tool: 'pen',
        color: PAD_INK_COLOR,
        width: PAD_INK_WIDTH,
        opacity: 1,
        points,
        bbox: computeBBox(points),
        z: prev.length,
        createdAt: 0,
      };
      apply([...prev, stroke], prev);
      setPendingClear((n) => n + 1);
    },
    [apply],
  );

  const eraseAt = useCallback(
    (x: number, y: number) => {
      const prev = strokesRef.current;
      const next = prev.filter((s) => !strokeHitsCircle(s, x, y, ERASE_RADIUS));
      if (next.length === prev.length) return;
      apply(next, erasing.current ? null : prev);
      erasing.current = true;
    },
    [apply],
  );
  const eraseEnd = useCallback(() => {
    erasing.current = false;
  }, []);
  const setDrawing = useCallback((d: boolean) => onDrawingChange?.(d), [onDrawingChange]);

  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    strokesRef.current = last;
    setStrokes(last);
    onChange?.(encodeHandwriting(last));
  };
  const clear = () => {
    if (!strokesRef.current.length) return;
    apply([], strokesRef.current);
  };

  const pan = usePanGesture({
    manualActivation: true,
    maxPointers: 1,
    minDistance: 0,
    onBegin: (e) => {
      'worklet';
      const isPen = e.pointerType !== PointerType.TOUCH;
      if (!readOnlySV.value && (isPen || fingerSV.value) && e.numberOfPointers === 1) GestureStateManager.activate(e.handlerTag);
      else GestureStateManager.fail(e.handlerTag);
    },
    onActivate: (e) => {
      'worklet';
      const s = scaleSV.value;
      const x = Math.min(PAD_WIDTH, Math.max(0, e.x / s));
      const y = Math.min(PAD_HEIGHT, Math.max(0, e.y / s));
      active.value = true;
      lastX.value = x;
      lastY.value = y;
      scheduleOnRN(setDrawing, true);
      if (eraserSV.value) {
        scheduleOnRN(eraseAt, x, y);
      } else {
        const p = e.pointerType === PointerType.STYLUS && e.stylusData && e.stylusData.pressure > 0 ? e.stylusData.pressure : DEFAULT_PRESSURE;
        live.set([x, y, p]);
      }
    },
    onUpdate: (e) => {
      'worklet';
      if (!active.value) return;
      const s = scaleSV.value;
      const x = Math.min(PAD_WIDTH, Math.max(0, e.x / s));
      const y = Math.min(PAD_HEIGHT, Math.max(0, e.y / s));
      if (eraserSV.value) {
        if (Math.hypot(x - lastX.value, y - lastY.value) >= ERASE_RADIUS / 3) {
          lastX.value = x;
          lastY.value = y;
          scheduleOnRN(eraseAt, x, y);
        }
        return;
      }
      const [sx, sy] = smoothPoint(lastX.value, lastY.value, x, y, 0.28);
      if (Math.hypot(sx - lastX.value, sy - lastY.value) < 0.5) return;
      lastX.value = sx;
      lastY.value = sy;
      const p = e.pointerType === PointerType.STYLUS && e.stylusData && e.stylusData.pressure > 0 ? e.stylusData.pressure : DEFAULT_PRESSURE;
      live.modify((arr) => {
        'worklet';
        arr.push(sx, sy, p);
        return arr;
      });
    },
    onFinalize: () => {
      'worklet';
      if (!active.value) return;
      active.value = false;
      if (eraserSV.value) scheduleOnRN(eraseEnd);
      else if (live.value.length >= 3) scheduleOnRN(commit, live.value.slice());
      scheduleOnRN(setDrawing, false);
    },
  });

  const [EMPTY_PATH] = useState(emptyPath);
  const livePath = useDerivedValue(() => (live.value.length < 3 ? EMPTY_PATH : inkPath(live.value, 'pen', PAD_INK_WIDTH)));
  const picture = useMemo(() => recordStrokes(strokes, PAD_WIDTH, PAD_HEIGHT), [strokes]);
  const paper = useMemo(() => paperPicture('lined', PAD_WIDTH, PAD_HEIGHT), []);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.floor(e.nativeEvent.layout.width);
    if (w !== width) {
      setWidth(w);
      scaleSV.set(w / PAD_WIDTH);
    }
  };

  const k = width / PAD_WIDTH;
  const canvas = (
    <View
      onLayout={onLayout}
      style={[styles.box, { height: width ? (width * PAD_HEIGHT) / PAD_WIDTH : 240, borderColor: colors.hairlineStrong }]}
      accessible
      accessibilityLabel={accessibilityLabel ?? (readOnly ? `Handwritten answer, ${strokes.length} strokes` : 'Handwriting area')}
      accessibilityHint={readOnly ? undefined : 'Write your answer with the stylus'}
      collapsable={false}
    >
      {width > 0 ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <Group transform={[{ scale: k }]}>
            <Picture picture={paper} />
            <Picture picture={picture} />
            <Path path={livePath} color={PAD_INK_COLOR} />
          </Group>
        </Canvas>
      ) : null}
    </View>
  );

  if (readOnly) return canvas;

  return (
    <View style={{ gap: space[2] }}>
      <View style={styles.toolbar}>
        <IconButton icon={PenLine} label="Pen" selected={tool === 'pen'} tone={tool === 'pen' ? 'accent' : 'default'} onPress={() => setTool('pen')} />
        <IconButton icon={Eraser} label="Eraser" selected={tool === 'eraser'} tone={tool === 'eraser' ? 'accent' : 'default'} onPress={() => setTool('eraser')} />
        <IconButton icon={Undo2} label="Undo" disabled={!history.length} onPress={undo} />
        <IconButton icon={Trash2} label="Clear answer" disabled={!strokes.length} onPress={clear} />
        <View style={{ flex: 1 }} />
        <IconButton
          icon={Hand}
          label={fingerDrawing ? 'Finger writes: on' : 'Finger writes: off'}
          selected={fingerDrawing}
          tone={fingerDrawing ? 'accent' : 'default'}
          onPress={() => useInkSettings.getState().set({ fingerDrawing: !fingerDrawing })}
        />
      </View>
      <GestureDetector gesture={pan}>{canvas}</GestureDetector>
      <Text variant="caption" tone="muted">
        {fingerDrawing ? 'One finger writes. Scroll by dragging outside the box.' : 'Write with the S Pen; fingers scroll. Turn on finger writing with the hand button.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, overflow: 'hidden', backgroundColor: PAPER_COLORS.paper },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
});
