import {
  Canvas,
  Circle,
  DashPathEffect,
  Group,
  Image as SkiaImage,
  Line,
  Path,
  Picture,
  Rect,
  RoundedRect,
  Skia,
  vec,
  type SkImage,
} from '@shopify/react-native-skia';
import * as Haptics from 'expo-haptics';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { AppState, PixelRatio, Platform, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import {
  GestureDetector,
  GestureStateManager,
  PointerType,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import {
  useAnimatedReaction,
  useDerivedValue,
  useSharedValue,
  withDecay,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { showToast } from '@/stores/overlayStore';
import { isInkTool, useInkSettings } from '@/stores/inkSettingsStore';
import { useSetting } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';

import { EmeraldStylus } from '../../../../modules/emerald-stylus';

import { shapePoints } from '../geometry';
import { onImageReady } from '../images';
import { smoothPoint } from '../outline';
import { isScribble, scribbleTargets } from '../scribble';
import { inkPath, paperPicture, polylinePath } from '../skia';
import { recognizeShape, rulerEdgeAt, rulerPartAt, snapAngle, snapToRulerEdge, straightenAlong } from '../snap';
import { DEFAULT_PRESSURE, TOOL_DEFAULTS, type InkTool, type PaperTemplate, type TextElement } from '../types';
import { InkController, type SurfacePage } from './controller';
import { OverlayLayer } from './OverlayLayer';
import { TextLayer } from './TextLayer';
import {
  clampTranslation,
  DOC_MARGIN,
  fitWidthScale,
  layoutPages,
  MAX_ZOOM_FACTOR,
  MIN_ZOOM_FACTOR,
  nearestPage,
  pageAtY,
  visibleRange,
} from './viewport';

export type PageBackground =
  | { kind: 'paper'; template: PaperTemplate }
  | { kind: 'image' };

export type SurfacePageSpec = SurfacePage & { background: PageBackground };

export type InkSurfaceHandle = {
  undo: () => void;
  redo: () => void;
  scrollToPage: (index: number, animated?: boolean) => void;
  fitWidth: () => void;
  deleteSelection: () => void;
  recolorSelection: (color: string) => void;
  /** Turns the selection by `angle` radians (clockwise) about its centre. */
  rotateSelection: (angle: number) => void;
  /** Copies the selection next to itself and selects the copy. */
  duplicateSelection: () => void;
  clearSelection: () => void;
  /**
   * Places a stored image on the page in view, centred in the visible part,
   * and selects it with the lasso so it can be moved or resized at once.
   */
  insertImage: (file: string, naturalWidth: number, naturalHeight: number) => boolean;
  /** The lasso selection's page and bounds in page coordinates, if any. */
  selectionBounds: () => { pageIndex: number; pageKey: string; bbox: { minX: number; minY: number; maxX: number; maxY: number } } | null;
  controller: InkController;
};

export type InkSurfaceState = {
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  currentPage: number;
  /** Increments whenever any page's ink changes (e.g. to refresh thumbnails). */
  inkVersion: number;
};

type Props = {
  pages: SurfacePageSpec[];
  /** Raster backgrounds for 'image' pages (PDF pages). Called for visible pages only. */
  loadBackground?: (pageIndex: number, pixelWidth: number) => Promise<SkImage | null>;
  initialPage?: number;
  readOnly?: boolean;
  onStateChange?: (state: InkSurfaceState) => void;
  /** Rendered above the canvas, below text editing (e.g. search highlights). */
  overlay?: (pageIndex: number) => ReactNode;
  /** Taps on a page while read-only, in page coordinates (e.g. revealing recall covers). */
  onPageTap?: (pageIndex: number, x: number, y: number) => void;
  /**
   * Small tappable areas in page coordinates (e.g. link badges). A pen or
   * finger that starts on one does not draw; a tap calls onHotspotTap.
   */
  hotspots?: readonly Hotspot[];
  onHotspotTap?: (id: string) => void;
};

export type Hotspot = { id: string; pageIndex: number; x: number; y: number; width: number; height: number };

// Gesture modes (numbers so worklets can compare cheaply).
const MODE_NONE = 0;
const MODE_INK = 1;
const MODE_SHAPE = 2;
const MODE_ERASE = 3;
const MODE_LASSO = 4;
const MODE_MOVE = 5;
const MODE_RESIZE = 6;
const MODE_ROTATE = 7;
const MODE_LASER = 8;
const MODE_RULER_MOVE = 9;
const MODE_RULER_ROTATE = 10;

/** Ruler size in page units (a page is 1000 wide, about 210 mm). */
export const RULER_LENGTH = 900;
export const RULER_WIDTH = 72;
const RULER_KNOB = 24;
const UNITS_PER_MM = 1000 / 210;
/** Holding the pen this long (ms) within HOLD_SLOP screen points straightens the stroke. */
const HOLD_MS = 600;
const HOLD_SLOP = 5;
/** Laser trail length in points. */
const LASER_POINTS = 140;

// Built on first render (not at import): the web preview loads Skia asynchronously.
const emptyPath = () => Skia.PathBuilder.Make().build();
const RESOLUTION_BUCKETS = [900, 1400, 2000, 2800];

/** Millimetre ticks along the ruler's lower edge, in ruler-local coordinates. Built once. */
function rulerTicks() {
  const b = Skia.PathBuilder.Make();
  const half = RULER_LENGTH / 2;
  const edge = RULER_WIDTH / 2;
  const count = Math.floor(RULER_LENGTH / UNITS_PER_MM);
  for (let k = 0; k <= count; k++) {
    const x = -half + k * UNITS_PER_MM;
    const len = k % 10 === 0 ? 20 : k % 5 === 0 ? 13 : 7;
    b.moveTo(x, edge);
    b.lineTo(x, edge - len);
  }
  return b.build();
}

/**
 * A vertically scrolling, zoomable stack of pages that can be written on.
 * Stylus and mouse draw; fingers scroll and pinch-zoom (one finger draws
 * instead when finger drawing is enabled, and two fingers scroll).
 */
export const InkSurface = forwardRef<InkSurfaceHandle, Props>(function InkSurface(
  { pages, loadBackground, initialPage = 0, readOnly = false, onStateChange, overlay, onPageTap, hotspots, onHotspotTap },
  ref,
) {
  const { colors } = useTheme();
  const settings = useInkSettings();
  const paperTone = useSetting('paperTone');
  const [controller] = useState(() => new InkController());
  useSyncExternalStore(controller.subscribe, controller.getVersion);

  const layout = useMemo(() => layoutPages(pages), [pages]);
  const [view, setView] = useState({ width: 0, height: 0 });
  const [range, setRange] = useState<[number, number]>([0, Math.min(2, pages.length - 1)]);
  const [current, setCurrent] = useState(initialPage);
  const [editing, setEditing] = useState<{ index: number; original: TextElement | null; element: TextElement } | null>(null);
  const [backgrounds, setBackgrounds] = useState<Map<string, { image: SkImage; width: number }>>(new Map());

  // ---- Shared values --------------------------------------------------------
  const scale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const viewW = useSharedValue(0);
  const viewH = useSharedValue(0);
  const offsets = useSharedValue<number[]>(layout.offsets);
  const heights = useSharedValue<number[]>(layout.heights);
  const docWidth = useSharedValue(layout.width);
  const docHeight = useSharedValue(layout.total);
  const baseScale = useSharedValue(1);

  const toolSV = useSharedValue<string>(settings.tool);
  const shapeSV = useSharedValue<string>(settings.shapeTool);
  const fingerSV = useSharedValue(settings.fingerDrawing);
  const eraserRadiusSV = useSharedValue(settings.eraserRadius);
  const readOnlySV = useSharedValue(readOnly);

  const mode = useSharedValue(MODE_NONE);
  const pointerSV = useSharedValue<number>(PointerType.TOUCH);
  const livePage = useSharedValue(-1);
  const live = useSharedValue<number[]>([]);
  const lastX = useSharedValue(0);
  const lastY = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const rawX = useSharedValue(0);
  const rawY = useSharedValue(0);
  const rawP = useSharedValue(DEFAULT_PRESSURE);
  const eraserX = useSharedValue(-1000);
  const eraserY = useSharedValue(-1000);
  const eraserScale = useSharedValue(1);
  const eraserOpacity = useSharedValue(0);
  const erasePartial = useSharedValue(false);
  // S Pen side button: held state from the native listener, and what it does.
  const penButtonSV = useSharedValue(false);
  const penButtonActionSV = useSharedValue<string>(settings.penButton);
  const lasso = useSharedValue<number[]>([]);

  const selActive = useSharedValue(false);
  const selPage = useSharedValue(-1);
  const selBox = useSharedValue<number[]>([0, 0, 0, 0]);
  const selDx = useSharedValue(0);
  const selDy = useSharedValue(0);
  const selScale = useSharedValue(1);
  const selAngle = useSharedValue(0);
  const rotStart = useSharedValue(0);

  // Hold to straighten.
  const shapeHoldSV = useSharedValue(settings.shapeHold);
  const holdX = useSharedValue(0);
  const holdY = useSharedValue(0);
  const holdSince = useSharedValue(0);
  const snapped = useSharedValue(false);

  // Ruler, in document coordinates.
  const rulerOnSV = useSharedValue(settings.ruler);
  const rulerX = useSharedValue(500);
  const rulerY = useSharedValue(400);
  const rulerAngle = useSharedValue(0);
  const rulerGrab = useSharedValue(0);
  const rulerEdge = useSharedValue(0);
  const rulerStartX = useSharedValue(0);
  const rulerStartY = useSharedValue(0);
  const rulerStartAngle = useSharedValue(0);
  const rulerGrabAngle = useSharedValue(0);

  // Laser pointer trail (page coordinates of livePage).
  const laser = useSharedValue<number[]>([]);
  const laserOpacity = useSharedValue(0);

  // Hotspots as flat [page, x0, y0, x1, y1, ...] for the worklets; ids stay on the JS side.
  const hotspotSV = useSharedValue<number[]>([]);
  const hotspotIds = useRef<string[]>([]);
  useEffect(() => {
    const flat: number[] = [];
    const ids: string[] = [];
    for (const h of hotspots ?? []) {
      flat.push(h.pageIndex, h.x, h.y, h.x + h.width, h.y + h.height);
      ids.push(h.id);
    }
    hotspotIds.current = ids;
    hotspotSV.set(flat);
  }, [hotspots, hotspotSV]);

  // Keep worklet-visible settings in sync.
  useEffect(() => {
    toolSV.set(settings.tool);
    shapeSV.set(settings.shapeTool);
    fingerSV.set(settings.fingerDrawing);
    eraserRadiusSV.set(settings.eraserRadius);
    shapeHoldSV.set(settings.shapeHold);
  }, [
    settings.tool,
    settings.shapeTool,
    settings.fingerDrawing,
    settings.eraserRadius,
    settings.shapeHold,
    toolSV,
    shapeSV,
    fingerSV,
    eraserRadiusSV,
    shapeHoldSV,
  ]);

  // Pages redraw when one of their images finishes decoding.
  useEffect(() => onImageReady((file) => controller.imageReady(file)), [controller]);
  useEffect(() => readOnlySV.set(readOnly), [readOnly, readOnlySV]);
  useEffect(() => penButtonActionSV.set(settings.penButton), [settings.penButton, penButtonActionSV]);

  useEffect(() => {
    if (!EmeraldStylus) return;
    EmeraldStylus.enable().catch(() => undefined);
    penButtonSV.set(EmeraldStylus.isPressed());
    const sub = EmeraldStylus.addListener('onButtonChange', (e) => penButtonSV.set(e.pressed));
    return () => sub.remove();
  }, [penButtonSV]);

  useEffect(() => {
    if (settings.tool !== 'lasso') controller.clearSelection();
    // Leaving the text tool finishes the open text box.
    if (settings.tool !== 'text' && editingRef.current) {
      const e = editingRef.current;
      controller.commitText(e.index, e.original, e.element);
      editingRef.current = null;
      setEditing(null);
    }
  }, [settings.tool, controller]);

  // ---- Pages and layout -----------------------------------------------------
  useEffect(() => {
    controller.setPages(pages);
    offsets.set(layout.offsets);
    heights.set(layout.heights);
    docWidth.set(layout.width);
    docHeight.set(layout.total);
  }, [pages, layout, controller, offsets, heights, docWidth, docHeight]);

  // The last measured view size, kept on the JS side (shared value writes are
  // not readable back on the JS thread until the UI thread has applied them).
  const viewSize = useRef({ width: 0, height: 0 });

  const applyFit = useCallback(
    (pageIndex: number, animated: boolean) => {
      const { width: w, height: h } = viewSize.current;
      if (!w) return;
      const s = fitWidthScale(w, layout.width);
      baseScale.set(s);
      const nextTx = clampTranslation((w - layout.width * s) / 2, layout.width * s, w, DOC_MARGIN);
      const nextTy = clampTranslation(DOC_MARGIN - (layout.offsets[pageIndex] ?? 0) * s, layout.total * s, h, DOC_MARGIN);
      if (animated) {
        scale.set(withTiming(s, { duration: 220 }));
        tx.set(withTiming(nextTx, { duration: 220 }));
        ty.set(withTiming(nextTy, { duration: 220 }));
      } else {
        scale.set(s);
        tx.set(nextTx);
        ty.set(nextTy);
      }
    },
    [layout, baseScale, scale, tx, ty],
  );

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    const first = viewSize.current.width === 0;
    const widthChanged = Math.abs(viewSize.current.width - width) > 1;
    viewSize.current = { width, height };
    viewW.set(width);
    viewH.set(height);
    setView({ width, height });
    // Re-fit on first layout and on width changes (rotation, split view).
    // A height-only change (a toolbar appearing) keeps the reader's zoom.
    if (first || widthChanged) applyFit(first ? initialPage : current, false);
  };

  // Visible pages and current page follow the viewport.
  useAnimatedReaction(
    () => {
      const r = visibleRange(offsets.value, heights.value, ty.value, scale.value, viewH.value || 1);
      const center = (viewH.value / 2 - ty.value) / scale.value;
      return [r[0], r[1], nearestPage(offsets.value, heights.value, center)];
    },
    (next, prev) => {
      if (!prev || next[0] !== prev[0] || next[1] !== prev[1]) scheduleOnRN(setRange, [next[0]!, next[1]!] as [number, number]);
      if (!prev || next[2] !== prev[2]) scheduleOnRN(setCurrent, next[2]!);
    },
  );

  useEffect(() => {
    for (let i = range[0]; i <= range[1]; i++) controller.ensureLoaded(i);
  }, [range, controller, pages]);

  // Raster backgrounds (PDF pages): load visible pages at a resolution that matches the zoom.
  const [zoomBucket, setZoomBucket] = useState(0);
  // Read on the JS thread; native modules are not callable inside worklets.
  const pixelRatio = PixelRatio.get();
  useAnimatedReaction(
    () => {
      const px = layout.width * scale.value * pixelRatio;
      let b = 0;
      while (b < RESOLUTION_BUCKETS.length - 1 && px > RESOLUTION_BUCKETS[b]! * 1.1) b++;
      return b;
    },
    (b, prev) => {
      if (b !== prev) scheduleOnRN(setZoomBucket, b);
    },
  );
  useEffect(() => {
    if (!loadBackground) return;
    let cancelled = false;
    const want = RESOLUTION_BUCKETS[zoomBucket]!;
    const keep = new Set<string>();
    for (let i = range[0]; i <= range[1]; i++) {
      const page = pages[i];
      if (!page) continue;
      keep.add(page.key);
      const have = backgrounds.get(page.key);
      if (have && have.width >= want) continue;
      loadBackground(i, want)
        .then((image) => {
          if (cancelled || !image) return;
          setBackgrounds((prev) => {
            const next = new Map(prev);
            next.set(page.key, { image, width: want });
            return next;
          });
        })
        .catch(() => undefined);
    }
    // Drop images far from the viewport so large PDFs do not exhaust memory.
    if ([...backgrounds.keys()].some((k) => !keep.has(k))) {
      setBackgrounds((prev) => new Map([...prev].filter(([k]) => keep.has(k))));
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, zoomBucket, loadBackground, pages]);

  // ---- Selection mirror -----------------------------------------------------
  const sel = controller.selection;
  useEffect(() => {
    if (sel) {
      selActive.set(true);
      selPage.set(sel.pageIndex);
      selBox.set([sel.bbox.minX, sel.bbox.minY, sel.bbox.maxX, sel.bbox.maxY]);
    } else {
      selActive.set(false);
      selPage.set(-1);
    }
    selDx.set(0);
    selDy.set(0);
    selScale.set(1);
    selAngle.set(0);
  }, [sel, sel?.bbox, selActive, selPage, selBox, selDx, selDy, selScale, selAngle]);

  // The ruler appears in the middle of what is on screen, level.
  useEffect(() => {
    rulerOnSV.set(settings.ruler);
    if (!settings.ruler) return;
    const s = scale.get() || 1;
    const { width: w, height: h } = viewSize.current;
    rulerX.set(Math.max(RULER_LENGTH / 2, Math.min(layout.width - RULER_LENGTH / 2, (w / 2 - tx.get()) / s)));
    rulerY.set((h / 2 - ty.get()) / s);
    rulerAngle.set(0);
    // Only when it is switched on, not on every layout change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.ruler]);

  // Clear the live stroke only after the committed picture has rendered.
  const [pendingClear, setPendingClear] = useState(0);
  useEffect(() => {
    if (pendingClear) {
      live.set([]);
      lasso.set([]);
    }
  }, [pendingClear, live, lasso]);

  // A text box being edited is saved if the editor closes or the app goes to
  // the background before it loses focus, so typed text is never dropped.
  const editingRef = useRef(editing);
  useEffect(() => {
    editingRef.current = editing;
  }, [editing]);
  useEffect(() => {
    const flush = () => {
      const e = editingRef.current;
      if (e) controller.commitText(e.index, e.original, e.element);
      editingRef.current = null;
    };
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') {
        flush();
        setEditing(null);
      }
    });
    return () => {
      sub.remove();
      flush();
    };
  }, [controller]);

  // ---- JS callbacks from worklets -------------------------------------------
  const commitInk = useCallback(
    (index: number, points: number[], asShape: boolean, straightened = false) => {
      const s = useInkSettings.getState();
      const tool = asShape || !isInkTool(s.tool) ? 'pen' : s.tool;
      // Scribble to erase: a zig-zag over ink removes that ink instead of adding the scribble.
      if (!asShape && !straightened && s.scribbleErase && tool !== 'highlighter' && isScribble(points)) {
        const page = controller.pages[index];
        const st = page && controller.state(page.key);
        const targets = st ? scribbleTargets(points, st.strokes) : [];
        if (targets.length && controller.removeStrokes(index, new Set(targets.map((t) => t.id)))) {
          Haptics.selectionAsync().catch(() => undefined);
          setPendingClear((n) => n + 1);
          return;
        }
      }
      controller.addStroke(index, points, {
        tool,
        color: s.colors[tool],
        width: s.widths[tool],
        opacity: TOOL_DEFAULTS[tool].opacity,
      });
      setPendingClear((n) => n + 1);
    },
    [controller],
  );
  const eraseAt = useCallback(
    (index: number, x0: number, y0: number, x1: number, y1: number, partial: boolean) => {
      controller.eraseAlong(index, x0, y0, x1, y1, useInkSettings.getState().eraserRadius, partial);
    },
    [controller],
  );
  const eraseEnd = useCallback(() => controller.eraseEnd(), [controller]);
  const lassoEnd = useCallback(
    (index: number, poly: number[]) => {
      controller.selectLasso(index, poly);
      setPendingClear((n) => n + 1);
    },
    [controller],
  );
  const transformEnd = useCallback(
    (dx: number, dy: number, s: number) => controller.transformSelection(dx, dy, s),
    [controller],
  );
  const rotateEnd = useCallback((angle: number) => controller.rotateSelection(angle), [controller]);
  const clearSel = useCallback(() => controller.clearSelection(), [controller]);
  const selectTap = useCallback(
    (index: number, x: number, y: number) => {
      if (!controller.selectAt(index, x, y)) controller.clearSelection();
    },
    [controller],
  );
  const snapFeedback = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
  }, []);
  const pickColor = useCallback(
    (index: number, x: number, y: number) => {
      const hit = controller.colorAt(index, x, y);
      const s = useInkSettings.getState();
      if (!hit) {
        showToast({ message: 'No ink there. Tap a stroke to take its colour.' });
        return;
      }
      // Highlighter colours go to the highlighter; everything else to the last pen or pencil.
      const target: InkTool = hit.tool === 'highlighter' ? 'highlighter' : s.lastInkTool === 'highlighter' ? 'pen' : s.lastInkTool;
      s.setColor(target, hit.color);
      s.set({ tool: target });
    },
    [controller],
  );
  const onHotspotTapRef = useRef(onHotspotTap);
  useEffect(() => {
    onHotspotTapRef.current = onHotspotTap;
  }, [onHotspotTap]);
  const hotspotTap = useCallback((i: number) => {
    const id = hotspotIds.current[i];
    if (id) onHotspotTapRef.current?.(id);
  }, []);
  const pageTapRef = useRef(onPageTap);
  useEffect(() => {
    pageTapRef.current = onPageTap;
  }, [onPageTap]);
  const pageTap = useCallback((index: number, x: number, y: number) => pageTapRef.current?.(index, x, y), []);
  const textTap = useCallback(
    (index: number, x: number, y: number) => {
      // Tapping elsewhere finishes the current text box first.
      const open = editingRef.current;
      if (open) {
        controller.commitText(open.index, open.original, open.element);
        editingRef.current = null;
      }
      const s = useInkSettings.getState();
      const existing = controller.textAt(index, x, y);
      if (existing) {
        setEditing({ index, original: existing, element: existing });
        return;
      }
      const el = controller.newText(index, x, y, { color: s.textColor, fontSize: s.textSize });
      if (el) setEditing({ index, original: null, element: el });
    },
    [controller],
  );

  // ---- Gestures --------------------------------------------------------------
  /** True while the S Pen side button is held and set to erase. */
  const buttonErases = () => {
    'worklet';
    return penButtonSV.value && pointerSV.value !== PointerType.TOUCH && penButtonActionSV.value !== 'off';
  };
  const beginErase = (page: number, x: number, y: number, fromX: number, fromY: number, partial: boolean) => {
    'worklet';
    mode.value = MODE_ERASE;
    erasePartial.value = partial;
    eraserX.value = x;
    eraserY.value = y;
    // The eraser circle pops in under the pen.
    eraserOpacity.value = withTiming(1, { duration: 90 });
    eraserScale.value = 0.6;
    eraserScale.value = withTiming(1, { duration: 160 });
    lastX.value = x;
    lastY.value = y;
    scheduleOnRN(eraseAt, page, fromX, fromY, x, y, partial);
  };
  /** Index of the hotspot under a document point, or -1. */
  const hotspotAt = (docX: number, docY: number) => {
    'worklet';
    const h = hotspotSV.value;
    if (!h.length) return -1;
    const i = pageAtY(offsets.value, heights.value, docY);
    if (i < 0) return -1;
    const y = docY - offsets.value[i]!;
    for (let k = 0; k < h.length; k += 5) {
      if (h[k] === i && docX >= h[k + 1]! && docX <= h[k + 3]! && y >= h[k + 2]! && y <= h[k + 4]!) return k / 5;
    }
    return -1;
  };
  /** Ruler part under a screen point for fingers and the mouse (the pen always writes): 0 none, 1 body, 2 knob. */
  const rulerPartUnder = (sx: number, sy: number, pointer: number) => {
    'worklet';
    if (!rulerOnSV.value || readOnlySV.value || pointer === PointerType.STYLUS) return 0;
    const s = scale.value;
    return rulerPartAt((sx - tx.value) / s, (sy - ty.value) / s, rulerX.value, rulerY.value, rulerAngle.value, RULER_LENGTH, RULER_WIDTH, Math.max(RULER_KNOB, 22 / s));
  };

  const draw = usePanGesture({
    manualActivation: true,
    maxPointers: 1,
    minDistance: 0,
    // Decide in onBegin: activation requests made before the gesture has
    // begun are ignored. Anything that is not a finger (stylus, S Pen eraser
    // end, mouse) counts as a pen.
    onBegin: (e) => {
      'worklet';
      const t = toolSV.value;
      const isPen = e.pointerType !== PointerType.TOUCH;
      pointerSV.value = e.pointerType;
      const grab = e.numberOfPointers === 1 ? rulerPartUnder(e.x, e.y, e.pointerType) : 0;
      rulerGrab.value = grab;
      if (grab) {
        GestureStateManager.activate(e.handlerTag);
        return;
      }
      const s = scale.value;
      if (hotspotAt((e.x - tx.value) / s, (e.y - ty.value) / s) >= 0) {
        GestureStateManager.fail(e.handlerTag);
        return;
      }
      const tapOnly = t === 'text' || t === 'eyedropper';
      const allowed = !readOnlySV.value && (!tapOnly || buttonErases()) && (isPen || fingerSV.value) && e.numberOfPointers === 1;
      if (allowed) GestureStateManager.activate(e.handlerTag);
      else GestureStateManager.fail(e.handlerTag);
    },
    onActivate: (e) => {
      'worklet';
      const s = scale.value;
      const docX = (e.x - tx.value) / s;
      const docY = (e.y - ty.value) / s;
      if (rulerGrab.value) {
        mode.value = rulerGrab.value === 2 ? MODE_RULER_ROTATE : MODE_RULER_MOVE;
        startX.value = docX;
        startY.value = docY;
        rulerStartX.value = rulerX.value;
        rulerStartY.value = rulerY.value;
        rulerStartAngle.value = rulerAngle.value;
        rulerGrabAngle.value = Math.atan2(docY - rulerY.value, docX - rulerX.value);
        return;
      }
      const i = pageAtY(offsets.value, heights.value, docY);
      const t = toolSV.value;
      if (i < 0) {
        mode.value = MODE_NONE;
        if (t === 'lasso' && selActive.value) scheduleOnRN(clearSel);
        return;
      }
      const x = docX;
      const y = docY - offsets.value[i]!;
      livePage.value = i;
      startX.value = x;
      startY.value = y;
      lastX.value = x;
      lastY.value = y;
      if (t !== 'laser') laserOpacity.value = 0;
      if (buttonErases()) {
        beginErase(i, x, y, x, y, penButtonActionSV.value === 'partialEraser');
      } else if (t === 'eraser' || t === 'partialEraser') {
        beginErase(i, x, y, x, y, t === 'partialEraser');
      } else if (t === 'laser') {
        mode.value = MODE_LASER;
        laserOpacity.value = 1;
        laser.value = [x, y];
      } else if (t === 'lasso') {
        const b = selBox.value;
        const pad = 14 / s;
        const handle = 26 / s;
        const cx = (b[0]! + b[2]!) / 2;
        const knobY = b[1]! - 6 - 34 / s;
        const onPage = selActive.value && selPage.value === i;
        if (onPage && Math.hypot(x - cx, y - knobY) < handle) {
          mode.value = MODE_ROTATE;
          rotStart.value = Math.atan2(y - (b[1]! + b[3]!) / 2, x - cx);
        } else if (onPage && Math.abs(x - b[2]!) < handle && Math.abs(y - b[3]!) < handle) {
          mode.value = MODE_RESIZE;
        } else if (onPage && x > b[0]! - pad && x < b[2]! + pad && y > b[1]! - pad && y < b[3]! + pad) {
          mode.value = MODE_MOVE;
        } else {
          if (selActive.value) scheduleOnRN(clearSel);
          mode.value = MODE_LASSO;
          lasso.value = [x, y];
        }
      } else if (t === 'line' || t === 'rect' || t === 'ellipse') {
        mode.value = MODE_SHAPE;
        live.value = shapePoints(t, x, y, x, y);
      } else {
        mode.value = MODE_INK;
        const p = pointerSV.value === PointerType.STYLUS && e.stylusData && e.stylusData.pressure > 0 ? e.stylusData.pressure : DEFAULT_PRESSURE;
        snapped.value = false;
        holdX.value = x;
        holdY.value = y;
        holdSince.value = Date.now();
        // Starting next to a ruler edge guides the whole stroke along it.
        const edge = rulerOnSV.value
          ? rulerEdgeAt(docX, docY, rulerX.value, rulerY.value, rulerAngle.value, RULER_LENGTH, RULER_WIDTH, Math.max(16, 30 / s))
          : 0;
        rulerEdge.value = edge;
        let px = x;
        let py = y;
        if (edge !== 0) {
          const q = snapToRulerEdge(docX, docY, rulerX.value, rulerY.value, rulerAngle.value, RULER_WIDTH, edge);
          px = q[0];
          py = q[1] - offsets.value[i]!;
        }
        rawX.value = px;
        rawY.value = py;
        rawP.value = p;
        lastX.value = px;
        lastY.value = py;
        live.value = [px, py, p];
      }
    },
    onUpdate: (e) => {
      'worklet';
      const m = mode.value;
      if (m === MODE_NONE) return;
      const s = scale.value;
      const docX = (e.x - tx.value) / s;
      const docY = (e.y - ty.value) / s;
      if (m === MODE_RULER_MOVE) {
        rulerX.value = rulerStartX.value + docX - startX.value;
        rulerY.value = rulerStartY.value + docY - startY.value;
        return;
      }
      if (m === MODE_RULER_ROTATE) {
        const a = rulerStartAngle.value + Math.atan2(docY - rulerY.value, docX - rulerX.value) - rulerGrabAngle.value;
        rulerAngle.value = snapAngle(a, 0.05);
        return;
      }
      const off = offsets.value[livePage.value]!;
      const x = docX;
      const y = docY - off;
      if ((m === MODE_INK || m === MODE_SHAPE || m === MODE_LASSO) && buttonErases()) {
        // The side-button state can arrive a few milliseconds after the pen
        // touches down, or the button is pressed mid-stroke. A stroke that has
        // only just started is discarded and erased over; a longer one is kept.
        const young = m !== MODE_INK || live.value.length <= 36;
        if (m === MODE_INK && !young) {
          scheduleOnRN(commitInk, livePage.value, live.value.slice(), false, snapped.value || rulerEdge.value !== 0);
        } else {
          live.value = [];
          lasso.value = [];
        }
        beginErase(livePage.value, x, y, young ? startX.value : x, young ? startY.value : y, penButtonActionSV.value === 'partialEraser');
        return;
      }
      if (m === MODE_INK) {
        // Once straightened, the shape stays put until the pen lifts.
        if (snapped.value) return;
        const p = pointerSV.value === PointerType.STYLUS && e.stylusData && e.stylusData.pressure > 0 ? e.stylusData.pressure : DEFAULT_PRESSURE;
        if (rulerEdge.value !== 0) {
          const q = snapToRulerEdge(docX, docY, rulerX.value, rulerY.value, rulerAngle.value, RULER_WIDTH, rulerEdge.value);
          rawX.value = q[0];
          rawY.value = q[1] - off;
          rawP.value = p;
          if (Math.hypot(q[0] - lastX.value, q[1] - off - lastY.value) < 0.5 / Math.max(1, s)) return;
          lastX.value = q[0];
          lastY.value = q[1] - off;
          live.modify((arr) => {
            'worklet';
            arr.push(q[0], q[1] - off, p);
            return arr;
          });
          return;
        }
        rawX.value = x;
        rawY.value = y;
        rawP.value = p;
        if (shapeHoldSV.value) {
          const now = Date.now();
          if (Math.hypot(x - holdX.value, y - holdY.value) > HOLD_SLOP / s) {
            holdX.value = x;
            holdY.value = y;
            holdSince.value = now;
          } else if (now - holdSince.value > HOLD_MS && live.value.length >= 24) {
            const shape = recognizeShape(live.value);
            if (shape) {
              live.value = shape.points;
              snapped.value = true;
              scheduleOnRN(snapFeedback);
              return;
            }
            // Nothing recognisable: do not try again during this pause.
            holdSince.value = now + 1e9;
          }
        }
        const [sx, sy] = smoothPoint(lastX.value, lastY.value, x, y, 0.28);
        if (Math.hypot(sx - lastX.value, sy - lastY.value) < 0.5 / Math.max(1, s)) return;
        lastX.value = sx;
        lastY.value = sy;
        live.modify((arr) => {
          'worklet';
          arr.push(sx, sy, p);
          return arr;
        });
      } else if (m === MODE_SHAPE) {
        live.value = shapePoints(shapeSV.value === 'rect' || toolSV.value === 'rect' ? 'rect' : toolSV.value === 'ellipse' ? 'ellipse' : 'line', startX.value, startY.value, x, y);
      } else if (m === MODE_ERASE) {
        eraserX.value = x;
        eraserY.value = y;
        if (Math.hypot(x - lastX.value, y - lastY.value) >= eraserRadiusSV.value / 3) {
          scheduleOnRN(eraseAt, livePage.value, lastX.value, lastY.value, x, y, erasePartial.value);
          lastX.value = x;
          lastY.value = y;
        }
      } else if (m === MODE_LASSO || m === MODE_LASER) {
        if (Math.hypot(x - lastX.value, y - lastY.value) < 2) return;
        lastX.value = x;
        lastY.value = y;
        if (m === MODE_LASSO) {
          lasso.modify((arr) => {
            'worklet';
            arr.push(x, y);
            return arr;
          });
        } else {
          laser.modify((arr) => {
            'worklet';
            arr.push(x, y);
            // Only the tail of the trail is kept.
            if (arr.length > LASER_POINTS * 2) arr.splice(0, 2);
            return arr;
          });
        }
      } else if (m === MODE_MOVE) {
        selDx.value = x - startX.value;
        selDy.value = y - startY.value;
      } else if (m === MODE_RESIZE) {
        const b = selBox.value;
        const w0 = Math.max(1, b[2]! - b[0]!);
        const h0 = Math.max(1, b[3]! - b[1]!);
        const k = Math.max((x - b[0]!) / w0, (y - b[1]!) / h0);
        selScale.value = Math.max(0.2, Math.min(6, k));
      } else if (m === MODE_ROTATE) {
        const b = selBox.value;
        const a = Math.atan2(y - (b[1]! + b[3]!) / 2, x - (b[0]! + b[2]!) / 2) - rotStart.value;
        selAngle.value = snapAngle(a, 0.06);
      }
    },
    onFinalize: () => {
      'worklet';
      const m = mode.value;
      mode.value = MODE_NONE;
      rulerGrab.value = 0;
      const i = livePage.value;
      if (m === MODE_INK && !snapped.value && rulerEdge.value === 0 && live.value.length >= 3 && Math.hypot(rawX.value - lastX.value, rawY.value - lastY.value) > 0.25) {
        // Smoothing trails the pen slightly; finish exactly where the pen lifted.
        live.modify((arr) => {
          'worklet';
          arr.push(rawX.value, rawY.value, rawP.value);
          return arr;
        });
      }
      if (m === MODE_INK && !snapped.value && rulerEdge.value === 0 && shapeHoldSV.value && live.value.length >= 24 && Date.now() - holdSince.value > HOLD_MS) {
        // No move events arrive while some pens rest perfectly still; decide at lift instead.
        const shape = recognizeShape(live.value);
        if (shape) {
          live.value = shape.points;
          snapped.value = true;
          scheduleOnRN(snapFeedback);
        }
      }
      if (m === MODE_INK && rulerEdge.value !== 0 && live.value.length >= 6) {
        live.value = straightenAlong(live.value, rulerAngle.value);
      }
      if (m === MODE_INK || m === MODE_SHAPE) {
        if (live.value.length >= 3) scheduleOnRN(commitInk, i, live.value.slice(), m === MODE_SHAPE, m === MODE_INK && (snapped.value || rulerEdge.value !== 0));
        else live.value = [];
      } else if (m === MODE_ERASE) {
        // Erase the last stretch the throttle skipped, then let the circle fade.
        if (eraserX.value !== lastX.value || eraserY.value !== lastY.value) {
          scheduleOnRN(eraseAt, i, lastX.value, lastY.value, eraserX.value, eraserY.value, erasePartial.value);
        }
        eraserOpacity.value = withTiming(0, { duration: 200 });
        eraserScale.value = withTiming(1.15, { duration: 200 });
        scheduleOnRN(eraseEnd);
      } else if (m === MODE_LASSO) {
        if (lasso.value.length >= 6) scheduleOnRN(lassoEnd, i, lasso.value.slice());
        else lasso.value = [];
      } else if (m === MODE_LASER) {
        laserOpacity.value = withDelay(450, withTiming(0, { duration: 450 }));
      } else if (m === MODE_MOVE || m === MODE_RESIZE) {
        scheduleOnRN(transformEnd, selDx.value, selDy.value, selScale.value);
      } else if (m === MODE_ROTATE) {
        scheduleOnRN(rotateEnd, selAngle.value);
      }
      rulerEdge.value = 0;
    },
  });

  const clampAll = () => {
    'worklet';
    tx.value = clampTranslation(tx.value, docWidth.value * scale.value, viewW.value, DOC_MARGIN);
    ty.value = clampTranslation(ty.value, docHeight.value * scale.value, viewH.value, DOC_MARGIN);
  };

  const navigate = usePanGesture({
    manualActivation: true,
    onBegin: (e) => {
      'worklet';
      // While editing, the pen and mouse write; in read-only mode they scroll too.
      if (!readOnlySV.value && e.pointerType !== PointerType.TOUCH) GestureStateManager.fail(e.handlerTag);
      // A finger on the ruler moves the ruler, not the page.
      else if (rulerPartUnder(e.x, e.y, e.pointerType)) GestureStateManager.fail(e.handlerTag);
    },
    onTouchesMove: (e) => {
      'worklet';
      // One finger scrolls unless finger drawing is on; then two are needed.
      const needed = fingerSV.value && !readOnlySV.value ? 2 : 1;
      if (e.numberOfTouches >= needed && mode.value === MODE_NONE) GestureStateManager.activate(e.handlerTag);
    },
    onUpdate: (e) => {
      'worklet';
      if (mode.value !== MODE_NONE) return;
      tx.value = clampTranslation(tx.value + e.changeX, docWidth.value * scale.value, viewW.value, DOC_MARGIN);
      ty.value += e.changeY;
      const minTy = viewH.value - docHeight.value * scale.value - DOC_MARGIN * 4;
      ty.value = Math.min(DOC_MARGIN * 4, Math.max(minTy, ty.value));
    },
    onDeactivate: (e) => {
      'worklet';
      const contentH = docHeight.value * scale.value;
      const lo = Math.min(DOC_MARGIN, viewH.value - contentH - DOC_MARGIN);
      const hi = contentH + DOC_MARGIN * 2 <= viewH.value ? (viewH.value - contentH) / 2 : DOC_MARGIN;
      ty.value = withDecay({ velocity: e.velocityY, clamp: [Math.min(lo, hi), hi], deceleration: 0.997 });
    },
  });

  const pinch = usePinchGesture({
    onUpdate: (e) => {
      'worklet';
      const s0 = scale.value;
      const s1 = Math.min(baseScale.value * MAX_ZOOM_FACTOR, Math.max(baseScale.value * MIN_ZOOM_FACTOR, s0 * e.scaleChange));
      const k = s1 / s0;
      tx.value = e.focalX - (e.focalX - tx.value) * k;
      ty.value = e.focalY - (e.focalY - ty.value) * k;
      scale.value = s1;
    },
    onDeactivate: () => {
      'worklet';
      clampAll();
    },
  });

  const tap = useTapGesture({
    onActivate: (e) => {
      'worklet';
      const s = scale.value;
      const docX = (e.x - tx.value) / s;
      const docY = (e.y - ty.value) / s;
      const hit = hotspotAt(docX, docY);
      if (hit >= 0) {
        scheduleOnRN(hotspotTap, hit);
        return;
      }
      const i = pageAtY(offsets.value, heights.value, docY);
      if (i < 0) return;
      const x = docX;
      const y = docY - offsets.value[i]!;
      if (readOnlySV.value) {
        scheduleOnRN(pageTap, i, x, y);
        return;
      }
      const t = toolSV.value;
      if (t === 'text') scheduleOnRN(textTap, i, x, y);
      else if (t === 'eyedropper') scheduleOnRN(pickColor, i, x, y);
      // A tap with the lasso selects the item under it (images included).
      else if (t === 'lasso' && rulerPartUnder(e.x, e.y, e.pointerType) === 0) scheduleOnRN(selectTap, i, x, y);
    },
  });

  const gestures = useSimultaneousGestures(draw, navigate, pinch, tap);

  // ---- Derived drawing values ------------------------------------------------
  const docTransform = useDerivedValue(() => [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }]);
  const liveTransform = useDerivedValue(() => [{ translateY: offsets.value[livePage.value] ?? 0 }]);
  const liveInkTool = isInkTool(settings.tool) ? settings.tool : 'pen';
  const liveWidth = settings.widths[liveInkTool];
  const [EMPTY_PATH] = useState(emptyPath);
  const livePath = useDerivedValue(() => {
    const pts = live.value;
    if (pts.length < 3) return EMPTY_PATH;
    return inkPath(pts, liveInkTool, liveWidth);
  });
  const lassoPath = useDerivedValue(() => (lasso.value.length >= 4 ? polylinePath(lasso.value, true) : EMPTY_PATH));
  // Live rotation pivots on the centre of the moved and scaled box.
  const selPivot = useDerivedValue(() => {
    const b = selBox.value;
    const s = selScale.value;
    return [b[0]! + selDx.value + ((b[2]! - b[0]!) * s) / 2, b[1]! + selDy.value + ((b[3]! - b[1]!) * s) / 2];
  });
  const selDecorTransform = useDerivedValue(() => {
    const [cx, cy] = selPivot.value as [number, number];
    return [
      { translateY: offsets.value[selPage.value] ?? 0 },
      { translateX: cx },
      { translateY: cy },
      { rotate: selAngle.value },
      { translateX: -cx },
      { translateY: -cy },
    ];
  });
  const selTransform = useDerivedValue(() => {
    const b = selBox.value;
    const [cx, cy] = selPivot.value as [number, number];
    return [
      { translateY: offsets.value[selPage.value] ?? 0 },
      { translateX: cx },
      { translateY: cy },
      { rotate: selAngle.value },
      { translateX: -cx },
      { translateY: -cy },
      { translateX: b[0]! + selDx.value },
      { translateY: b[1]! + selDy.value },
      { scale: selScale.value },
      { translateX: -b[0]! },
      { translateY: -b[1]! },
    ];
  });
  const selRect = useDerivedValue(() => {
    const b = selBox.value;
    const s = selScale.value;
    return Skia.XYWHRect(b[0]! + selDx.value - 6, b[1]! + selDy.value - 6, (b[2]! - b[0]!) * s + 12, (b[3]! - b[1]!) * s + 12);
  });
  const handleX = useDerivedValue(() => selBox.value[0]! + selDx.value + (selBox.value[2]! - selBox.value[0]!) * selScale.value + 6);
  const handleY = useDerivedValue(() => selBox.value[1]! + selDy.value + (selBox.value[3]! - selBox.value[1]!) * selScale.value + 6);
  const handleR = useDerivedValue(() => 9 / scale.value);
  // Rotate knob above the top edge, joined to it by a short stem.
  const knobX = useDerivedValue(() => (selPivot.value as number[])[0]!);
  const knobY = useDerivedValue(() => selBox.value[1]! + selDy.value - 6 - 34 / scale.value);
  const stemFrom = useDerivedValue(() => vec(knobX.value, knobY.value + 9 / scale.value));
  const stemTo = useDerivedValue(() => vec(knobX.value, selBox.value[1]! + selDy.value - 6));
  const eraserR = useDerivedValue(() => eraserRadiusSV.value * eraserScale.value);
  const hairline = useDerivedValue(() => 1.25 / scale.value);
  const laserPath = useDerivedValue(() => (laser.value.length >= 4 ? polylinePath(laser.value, false) : EMPTY_PATH));
  const laserCore = useDerivedValue(() => 3 / scale.value);
  const laserGlow = useDerivedValue(() => 11 / scale.value);
  const rulerTransform = useDerivedValue(() => [{ translateX: rulerX.value }, { translateY: rulerY.value }, { rotate: rulerAngle.value }]);
  const [RULER_TICKS] = useState(rulerTicks);

  const liveColor = settings.colors[liveInkTool];
  const liveOpacity = TOOL_DEFAULTS[liveInkTool].opacity;

  // ---- Imperative handle ----------------------------------------------------
  useImperativeHandle(
    ref,
    () => ({
      undo: () => controller.undo(),
      redo: () => controller.redo(),
      scrollToPage: (index: number, animated = true) => {
        const target = clampTranslation(DOC_MARGIN - (layout.offsets[index] ?? 0) * scale.get(), layout.total * scale.get(), viewSize.current.height, DOC_MARGIN);
        ty.set(animated ? withTiming(target, { duration: 260 }) : target);
      },
      fitWidth: () => applyFit(current, true),
      deleteSelection: () => controller.deleteSelection(),
      recolorSelection: (color: string) => controller.recolorSelection(color),
      rotateSelection: (angle: number) => controller.rotateSelection(angle),
      duplicateSelection: () => {
        controller.duplicateSelection();
      },
      clearSelection: () => controller.clearSelection(),
      insertImage: (file: string, naturalWidth: number, naturalHeight: number) => {
        const index = Math.max(0, Math.min(pages.length - 1, current));
        const page = pages[index];
        if (!page) return false;
        const s = scale.get() || 1;
        const { width: w, height: h } = viewSize.current;
        // Centre of the visible part of the page, in page coordinates.
        const cx = Math.max(0, Math.min(page.width, (w / 2 - tx.get()) / s));
        const cy = Math.max(0, Math.min(page.height, (h / 2 - ty.get()) / s - (layout.offsets[index] ?? 0)));
        // Make sure the page is loaded, then place and select the image.
        const place = () => {
          const img = controller.addImage(index, file, naturalWidth, naturalHeight, cx, cy, Math.min(600, (w / s) * 0.7));
          if (img) useInkSettings.getState().set({ tool: 'lasso' });
          return !!img;
        };
        if (controller.state(page.key)?.loaded) return place();
        controller.ensureLoaded(index).then(place).catch(() => undefined);
        return true;
      },
      selectionBounds: () => {
        const sel = controller.selection;
        return sel ? { pageIndex: sel.pageIndex, pageKey: sel.pageKey, bbox: { ...sel.bbox } } : null;
      },
      controller,
    }),
    [controller, layout, scale, ty, tx, applyFit, current, pages],
  );

  // Report editor state upward only when something the parent shows changes.
  const canUndo = controller.history.canUndo;
  const canRedo = controller.history.canRedo;
  const hasSelection = !!controller.selection;
  const inkVersion = controller.getVersion();
  useEffect(() => {
    onStateChange?.({ canUndo, canRedo, hasSelection, currentPage: current, inkVersion });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canUndo, canRedo, hasSelection, current, inkVersion]);

  // ---- Web: wheel scrolling and ctrl+wheel zoom for the development preview ----
  const wheelProps =
    Platform.OS === 'web'
      ? {
          onWheel: (ev: { deltaY: number; ctrlKey?: boolean; nativeEvent?: { offsetX?: number; offsetY?: number }; preventDefault?: () => void }) => {
            ev.preventDefault?.();
            if (ev.ctrlKey) {
              const s0 = scale.get();
              const s1 = Math.min(baseScale.get() * MAX_ZOOM_FACTOR, Math.max(baseScale.get() * MIN_ZOOM_FACTOR, s0 * (ev.deltaY < 0 ? 1.1 : 1 / 1.1)));
              const fx = viewW.get() / 2;
              const fy = viewH.get() / 2;
              tx.set(clampTranslation(fx - (fx - tx.get()) * (s1 / s0), layout.width * s1, viewW.get(), DOC_MARGIN));
              ty.set(clampTranslation(fy - (fy - ty.get()) * (s1 / s0), layout.total * s1, viewH.get(), DOC_MARGIN));
              scale.set(s1);
            } else {
              ty.set(clampTranslation(ty.get() - ev.deltaY, layout.total * scale.get(), viewH.get(), DOC_MARGIN));
            }
          },
        }
      : {};

  const visible: number[] = [];
  for (let i = Math.max(0, range[0]); i <= Math.min(pages.length - 1, range[1]); i++) visible.push(i);

  return (
    <View style={[styles.root, { backgroundColor: colors.chrome }]} onLayout={onLayout} {...(wheelProps as object)}>
      <GestureDetector gesture={gestures}>
        <View style={StyleSheet.absoluteFill} collapsable={false}>
          {view.width > 0 ? (
            <Canvas style={StyleSheet.absoluteFill}>
              <Group transform={docTransform}>
                {visible.map((i) => {
                  const page = pages[i]!;
                  const st = controller.state(page.key);
                  const bg = backgrounds.get(page.key);
                  return (
                    <Group key={page.key} transform={[{ translateY: layout.offsets[i]! }]}>
                      <Rect x={-1} y={-1} width={page.width + 2} height={page.height + 2} color={colors.hairlineStrong} />
                      {page.background.kind === 'paper' ? (
                        <Picture picture={paperPicture(page.background.template, page.width, page.height, paperTone)} />
                      ) : bg ? (
                        <SkiaImage image={bg.image} x={0} y={0} width={page.width} height={page.height} fit="fill" />
                      ) : (
                        <Rect x={0} y={0} width={page.width} height={page.height} color="#FFFFFF" />
                      )}
                      {st?.picture ? <Picture picture={st.picture} /> : null}
                    </Group>
                  );
                })}
                {sel && controller.state(sel.pageKey)?.selectedPicture ? (
                  <Group transform={selTransform}>
                    <Picture picture={controller.state(sel.pageKey)!.selectedPicture!} />
                  </Group>
                ) : null}
                {sel ? (
                  <Group transform={selDecorTransform}>
                    <Rect rect={selRect} color={colors.primary} style="stroke" strokeWidth={hairline}>
                      <DashPathEffect intervals={[6, 5]} />
                    </Rect>
                    <Circle cx={handleX} cy={handleY} r={handleR} color={colors.primary} />
                    <Line p1={stemFrom} p2={stemTo} color={colors.primary} strokeWidth={hairline} />
                    <Circle cx={knobX} cy={knobY} r={handleR} color={colors.surface} />
                    <Circle cx={knobX} cy={knobY} r={handleR} color={colors.primary} style="stroke" strokeWidth={hairline} />
                  </Group>
                ) : null}
                {settings.ruler && !readOnly ? (
                  <Group transform={rulerTransform}>
                    <RoundedRect
                      x={-RULER_LENGTH / 2}
                      y={-RULER_WIDTH / 2}
                      width={RULER_LENGTH}
                      height={RULER_WIDTH}
                      r={6}
                      color="rgba(236,240,238,0.86)"
                    />
                    <RoundedRect
                      x={-RULER_LENGTH / 2}
                      y={-RULER_WIDTH / 2}
                      width={RULER_LENGTH}
                      height={RULER_WIDTH}
                      r={6}
                      color="rgba(60,70,80,0.55)"
                      style="stroke"
                      strokeWidth={hairline}
                    />
                    <Path path={RULER_TICKS} color="rgba(60,70,80,0.7)" style="stroke" strokeWidth={1} />
                    <Circle cx={RULER_LENGTH / 2 - RULER_WIDTH / 2} cy={0} r={RULER_KNOB * 0.62} color={colors.primary} opacity={0.18} />
                    <Circle
                      cx={RULER_LENGTH / 2 - RULER_WIDTH / 2}
                      cy={0}
                      r={RULER_KNOB * 0.62}
                      color={colors.primary}
                      style="stroke"
                      strokeWidth={hairline}
                    />
                  </Group>
                ) : null}
                <Group transform={liveTransform}>
                  <Path
                    path={livePath}
                    color={liveColor}
                    opacity={liveOpacity}
                    blendMode={liveInkTool === 'highlighter' ? 'multiply' : 'srcOver'}
                  />
                  <Path path={lassoPath} color={colors.primary} style="stroke" strokeWidth={hairline}>
                    <DashPathEffect intervals={[5, 5]} />
                  </Path>
                  <Group opacity={eraserOpacity}>
                    <Circle cx={eraserX} cy={eraserY} r={eraserR} color="rgba(120,130,140,0.18)" />
                    <Circle cx={eraserX} cy={eraserY} r={eraserR} color="rgba(80,90,100,0.6)" style="stroke" strokeWidth={hairline} />
                  </Group>
                  <Group opacity={laserOpacity}>
                    <Path path={laserPath} color="rgba(239,68,68,0.22)" style="stroke" strokeWidth={laserGlow} strokeCap="round" strokeJoin="round" />
                    <Path path={laserPath} color="#EF4444" style="stroke" strokeWidth={laserCore} strokeCap="round" strokeJoin="round" />
                  </Group>
                </Group>
              </Group>
            </Canvas>
          ) : null}
          {overlay ? (
            <OverlayLayer pages={pages} offsets={layout.offsets} visible={visible} tx={tx} ty={ty} scale={scale} render={overlay} />
          ) : null}
          <TextLayer
            pages={pages}
            offsets={layout.offsets}
            visible={visible}
            controller={controller}
            tx={tx}
            ty={ty}
            scale={scale}
            editing={editing}
            onEditChange={(element) =>
              setEditing((e) => {
                const next = e ? { ...e, element } : e;
                editingRef.current = next;
                return next;
              })
            }
            onEditEnd={() => {
              // The ref is cleared by whoever commits first, so a blur that
              // races a tap elsewhere cannot save the same edit twice.
              const e = editingRef.current;
              if (e) controller.commitText(e.index, e.original, e.element);
              editingRef.current = null;
              setEditing(null);
            }}
          />
        </View>
      </GestureDetector>
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
});
