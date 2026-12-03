import {
  Circle,
  Eraser,
  EyeOff,
  Hand,
  Highlighter,
  Lasso,
  PenLine,
  Pencil,
  Redo2,
  Slash,
  Sparkles,
  Square,
  Trash,
  Type,
  Undo2,
  type LucideIcon,
} from 'lucide-react-native';
import { ScrollView, StyleSheet, View } from 'react-native';

import { IconButton, PressableScale, Text } from '@/components/ui';
import { isInkTool, useInkSettings, type EditorTool } from '@/stores/inkSettingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { HIGHLIGHTER_COLORS, INK_COLORS, WIDTH_PRESETS, type InkTool } from './types';

type Props = {
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDeleteSelection: () => void;
  onRecolorSelection: (color: string) => void;
  /** Hides the selected ink behind a recall cover. Omitted where covers are not supported. */
  onCoverSelection?: () => void;
  /** Asks Emerald about the selected ink (answers go to the suggestion layer). */
  onAskSelection?: () => void;
};

const TOOLS: { tool: EditorTool; icon: LucideIcon; label: string }[] = [
  { tool: 'pen', icon: PenLine, label: 'Pen' },
  { tool: 'pencil', icon: Pencil, label: 'Pencil' },
  { tool: 'highlighter', icon: Highlighter, label: 'Highlighter' },
  { tool: 'eraser', icon: Eraser, label: 'Eraser' },
  { tool: 'lasso', icon: Lasso, label: 'Lasso select' },
  { tool: 'text', icon: Type, label: 'Text' },
  { tool: 'line', icon: Slash, label: 'Shapes' },
];

const SHAPES: { tool: 'line' | 'rect' | 'ellipse'; icon: LucideIcon; label: string }[] = [
  { tool: 'line', icon: Slash, label: 'Straight line' },
  { tool: 'rect', icon: Square, label: 'Rectangle' },
  { tool: 'ellipse', icon: Circle, label: 'Ellipse' },
];

/** Editing tools for notebooks and PDF annotation. */
export function InkToolbar({ canUndo, canRedo, hasSelection, onUndo, onRedo, onDeleteSelection, onRecolorSelection, onCoverSelection, onAskSelection }: Props) {
  const { colors } = useTheme();
  const s = useInkSettings();
  const isShape = s.tool === 'line' || s.tool === 'rect' || s.tool === 'ellipse';
  const isEraser = s.tool === 'eraser' || s.tool === 'partialEraser';
  const inkTool: InkTool | null = isInkTool(s.tool) ? s.tool : isShape ? 'pen' : null;

  const selectTool = (tool: EditorTool) => {
    if (tool === 'line') s.set({ tool: s.shapeTool });
    else if (tool === 'eraser' && isEraser) s.set({ tool: s.tool === 'eraser' ? 'partialEraser' : 'eraser' });
    else s.set({ tool });
  };

  return (
    <View style={[styles.bar, { backgroundColor: colors.surface, borderColor: colors.hairline }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.group}>
          {TOOLS.map((t) => {
            const active = t.tool === 'line' ? isShape : t.tool === 'eraser' ? isEraser : s.tool === t.tool;
            return <IconButton key={t.tool} icon={t.icon} label={t.label} selected={active} tone={active ? 'accent' : 'default'} onPress={() => selectTool(t.tool)} />;
          })}
        </View>
        <Divider />

        {hasSelection && s.tool === 'lasso' ? (
          <View style={styles.group}>
            <Text variant="label" tone="secondary">
              Selection
            </Text>
            {INK_COLORS.slice(0, 5).map((c) => (
              <Swatch key={c.id} color={c.value} label={`Recolour ${c.label}`} selected={false} onPress={() => onRecolorSelection(c.value)} />
            ))}
            {onCoverSelection ? <IconButton icon={EyeOff} label="Cover for recall practice" onPress={onCoverSelection} /> : null}
            {onAskSelection ? <IconButton icon={Sparkles} label="Ask Emerald about the selection" onPress={onAskSelection} /> : null}
            <IconButton icon={Trash} label="Delete selection" tone="danger" onPress={onDeleteSelection} />
          </View>
        ) : isEraser ? (
          <View style={styles.group}>
            <Segment label="Whole stroke" active={s.tool === 'eraser'} onPress={() => s.set({ tool: 'eraser' })} />
            <Segment label="Partial" active={s.tool === 'partialEraser'} onPress={() => s.set({ tool: 'partialEraser' })} />
            {[6, 10, 20].map((r) => (
              <Segment key={r} label={r === 6 ? 'S' : r === 10 ? 'M' : 'L'} active={s.eraserRadius === r} onPress={() => s.set({ eraserRadius: r })} />
            ))}
          </View>
        ) : s.tool === 'text' ? (
          <View style={styles.group}>
            {INK_COLORS.map((c) => (
              <Swatch key={c.id} color={c.value} label={c.label} selected={s.textColor === c.value} onPress={() => s.set({ textColor: c.value })} />
            ))}
            {[16, 22, 32].map((size) => (
              <Segment key={size} label={size === 16 ? 'Small' : size === 22 ? 'Medium' : 'Large'} active={s.textSize === size} onPress={() => s.set({ textSize: size })} />
            ))}
            <Text variant="caption" tone="muted">
              Tap the page to add or edit text
            </Text>
          </View>
        ) : s.tool === 'lasso' ? (
          <Text variant="caption" tone="muted" style={{ paddingHorizontal: space[2] }}>
            Circle ink or text to select it, then drag to move or pull the corner to resize
          </Text>
        ) : inkTool ? (
          <View style={styles.group}>
            {isShape
              ? SHAPES.map((shape) => (
                  <IconButton
                    key={shape.tool}
                    icon={shape.icon}
                    label={shape.label}
                    selected={s.tool === shape.tool}
                    onPress={() => s.set({ tool: shape.tool, shapeTool: shape.tool })}
                  />
                ))
              : null}
            {(inkTool === 'highlighter' ? HIGHLIGHTER_COLORS : INK_COLORS).map((c) => (
              <Swatch key={c.id} color={c.value} label={c.label} selected={s.colors[inkTool] === c.value} onPress={() => s.setColor(inkTool, c.value)} />
            ))}
            <Divider />
            {WIDTH_PRESETS[inkTool].map((w) => (
              <WidthDot key={w} width={w} tool={inkTool} active={Math.abs(s.widths[inkTool] - w) < 0.01} onPress={() => s.setWidth(inkTool, w)} />
            ))}
          </View>
        ) : null}
      </ScrollView>
      <View style={styles.group}>
        <IconButton icon={Undo2} label="Undo" disabled={!canUndo} onPress={onUndo} />
        <IconButton icon={Redo2} label="Redo" disabled={!canRedo} onPress={onRedo} />
        <IconButton
          icon={Hand}
          label={s.fingerDrawing ? 'Finger drawing on. Two fingers scroll' : 'Finger drawing off. Only the pen draws'}
          selected={s.fingerDrawing}
          tone={s.fingerDrawing ? 'accent' : 'default'}
          onPress={() => s.set({ fingerDrawing: !s.fingerDrawing })}
        />
      </View>
    </View>
  );
}

function Divider() {
  const { colors } = useTheme();
  return <View style={{ width: StyleSheet.hairlineWidth, height: 24, backgroundColor: colors.hairlineStrong, marginHorizontal: space[2] }} />;
}

function Swatch({ color, label, selected, onPress }: { color: string; label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      hitSlop={4}
      style={[styles.swatchRing, { borderColor: selected ? colors.text : 'transparent' }]}
    >
      <View style={[styles.swatch, { backgroundColor: color }]} />
    </PressableScale>
  );
}

function WidthDot({ width, tool, active, onPress }: { width: number; tool: InkTool; active: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const size = tool === 'highlighter' ? Math.min(22, 6 + width / 2) : Math.min(18, 3 + width * 1.6);
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityLabel={`Width ${width}`}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.widthCell, { backgroundColor: active ? colors.raised : 'transparent', borderColor: active ? colors.hairlineStrong : 'transparent' }]}
    >
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.text }} />
    </PressableScale>
  );
}

function Segment({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.segment, { backgroundColor: active ? colors.raised : 'transparent', borderColor: active ? colors.hairlineStrong : 'transparent' }]}
    >
      <Text variant="label" tone={active ? 'primary' : 'secondary'}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingHorizontal: space[1],
    minHeight: 52,
  },
  scroll: { alignItems: 'center', paddingRight: space[2] },
  group: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  swatchRing: { padding: 2, borderRadius: 14, borderWidth: 2, marginHorizontal: 1 },
  swatch: { width: 22, height: 22, borderRadius: 11 },
  widthCell: { width: 36, height: 36, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  segment: { minHeight: 34, paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'center' },
});
