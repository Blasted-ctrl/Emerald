import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { ArrowRight, Plus, Trash2, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { Button, IconButton, SegmentedControl, Text, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { iconStroke, radius, space } from '@/theme/tokens';

import {
  describeOperation,
  layoutTree,
  MAX_OPERATIONS,
  OPS_BY_KIND,
  runStructure,
  STRUCTURE_LABELS,
  type Frame,
  type Operation,
  type StructureKind,
  type StructureOp,
} from '../engines/structures';
import { LIMITS, type DataStructureViz } from '../schema';
import { ExperimentFrame, PanelSection } from '../ui/Panel';
import { PlayerControls, useStepPlayer } from '../ui/Player';
import { type ExperimentProps } from './shared';

const STARTERS: Record<StructureKind, Operation[]> = {
  stack: [{ op: 'push', value: 4 }, { op: 'push', value: 9 }, { op: 'pop' }],
  queue: [{ op: 'enqueue', value: 4 }, { op: 'enqueue', value: 9 }, { op: 'dequeue' }],
  'linked-list': [{ op: 'insert', value: 3 }, { op: 'insert', value: 8 }, { op: 'search', value: 8 }],
  bst: [{ op: 'insert', value: 50 }, { op: 'insert', value: 30 }, { op: 'insert', value: 70 }, { op: 'search', value: 70 }],
};

/** Stack and queue share an entry; lists and trees have their own. */
function switchable(kind: StructureKind): StructureKind[] {
  return kind === 'stack' || kind === 'queue' ? ['stack', 'queue'] : [kind];
}

function NodeBox({ value, state }: { value: number; state: 'normal' | 'visit' | 'result' }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.node,
        {
          borderColor: state === 'normal' ? colors.hairlineStrong : colors.primary,
          backgroundColor: state === 'result' ? colors.primary : state === 'visit' ? colors.accentSoft : colors.surface,
        },
      ]}
    >
      <Text variant="mono" tabular tone={state === 'result' ? 'onPrimary' : 'primary'}>
        {value}
      </Text>
    </View>
  );
}

function ListView({ frame, kind }: { frame: Frame; kind: StructureKind }) {
  const { colors } = useTheme();
  if (frame.snapshot.kind !== 'list') return null;
  const cells = frame.snapshot.cells;
  const stateOf = (id: number) => (frame.result.includes(id) ? 'result' : frame.highlight.includes(id) ? 'visit' : 'normal');
  if (!cells.length) {
    return (
      <Text variant="body" tone="muted">
        Empty
      </Text>
    );
  }
  if (kind === 'stack') {
    return (
      <View style={{ alignItems: 'center', gap: space[1] }}>
        <Text variant="caption" tone="muted">
          top
        </Text>
        {[...cells].reverse().map((c) => (
          <NodeBox key={c.id} value={c.value} state={stateOf(c.id)} />
        ))}
        <View style={[styles.base, { backgroundColor: colors.hairlineStrong }]} />
      </View>
    );
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.listRow}>
      {kind === 'queue' ? (
        <Text variant="caption" tone="muted">
          front
        </Text>
      ) : (
        <Text variant="caption" tone="muted">
          head
        </Text>
      )}
      {cells.map((c, i) => (
        <View key={c.id} style={styles.listRow}>
          <NodeBox value={c.value} state={stateOf(c.id)} />
          {kind === 'linked-list' ? (
            <ArrowRight size={16} color={colors.textMuted} strokeWidth={iconStroke} />
          ) : i === cells.length - 1 ? null : (
            <View style={{ width: space[1] }} />
          )}
        </View>
      ))}
      <Text variant="caption" tone="muted">
        {kind === 'queue' ? 'back' : 'null'}
      </Text>
    </ScrollView>
  );
}

const NODE = 40;
const LEVEL = 64;

function TreeView({ frame }: { frame: Frame }) {
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const layout = useMemo(() => (frame.snapshot.kind === 'tree' ? layoutTree(frame.snapshot.tree) : null), [frame.snapshot]);
  const col = layout && layout.columns ? Math.max(NODE + 4, Math.min(72, w / layout.columns)) : 0;
  const contentW = layout ? Math.max(w, col * layout.columns) : w;
  const offset = layout ? (contentW - col * layout.columns) / 2 : 0;
  const pos = useMemo(() => {
    const m = new Map<number, { x: number; y: number }>();
    for (const n of layout?.nodes ?? []) m.set(n.id, { x: offset + (n.x + 0.5) * col, y: NODE / 2 + 8 + n.y * LEVEL });
    return m;
  }, [layout, offset, col]);
  const edges = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    for (const e of layout?.edges ?? []) {
      const a = pos.get(e.from)!;
      const c = pos.get(e.to)!;
      b.moveTo(a.x, a.y).lineTo(c.x, c.y);
    }
    return b.build();
  }, [layout, pos]);
  if (!layout) return null;
  const height = Math.max(1, layout.levels) * LEVEL + 16;
  const stateOf = (id: number) => (frame.result.includes(id) ? 'result' : frame.highlight.includes(id) ? 'visit' : 'normal');
  return (
    <View onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
      {layout.nodes.length === 0 ? (
        <Text variant="body" tone="muted">
          Empty tree
        </Text>
      ) : w > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ width: contentW, height }}>
            <Canvas style={StyleSheet.absoluteFill}>
              <Path path={edges} color={colors.hairlineStrong} style="stroke" strokeWidth={1.5} />
            </Canvas>
            {layout.nodes.map((n) => {
              const p = pos.get(n.id)!;
              return (
                <View key={n.id} style={{ position: 'absolute', left: p.x - NODE / 2, top: p.y - NODE / 2 }}>
                  <NodeBox value={n.value} state={stateOf(n.id)} />
                </View>
              );
            })}
          </View>
        </ScrollView>
      ) : null}
    </View>
  );
}

export function StructureExperiment({ viz, onChange, aside, compact }: ExperimentProps<DataStructureViz>) {
  const { colors } = useTheme();
  const { structure, operations } = viz.params;
  const frames = useMemo(() => runStructure(structure, operations), [structure, operations]);
  const player = useStepPlayer(frames.length, 650);
  const frame = frames[compact ? frames.length - 1 : player.index]!;
  const ops = OPS_BY_KIND[structure];
  const [op, setOp] = useState<StructureOp>(ops[0]!);
  const [value, setValue] = useState('5');
  const currentOp = ops.includes(op) ? op : ops[0]!;
  const needsValue = currentOp !== 'pop' && currentOp !== 'dequeue';
  const n = Number(value);
  const valueOk = !needsValue || (value.trim() !== '' && Number.isInteger(n) && Math.abs(n) <= LIMITS.value);

  const setOps = (next: Operation[], kind: StructureKind = structure) => {
    player.reset();
    onChange({ ...viz, params: { structure: kind, operations: next } });
  };

  const canvas = (
    <View style={{ gap: space[4] }}>
      <View style={[styles.stage, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
        {structure === 'bst' ? <TreeView frame={frame} /> : <ListView frame={frame} kind={structure} />}
      </View>
      {!compact ? (
        <>
          <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
            {frame.opIndex >= 0 ? `${describeOperation(operations[frame.opIndex]!)}: ` : ''}
            {frame.note}
          </Text>
          <PlayerControls player={player} position={`Step ${player.index} of ${frames.length - 1}`} progress={frames.length > 1 ? player.index / (frames.length - 1) : 1} />
        </>
      ) : null}
    </View>
  );

  const panel = (
    <>
      {switchable(structure).length > 1 ? (
        <PanelSection title="Structure">
          <SegmentedControl
            accessibilityLabel="Structure"
            value={structure}
            onChange={(k) => {
              setOp(OPS_BY_KIND[k][0]!);
              setOps(STARTERS[k], k);
            }}
            options={switchable(structure).map((k) => ({ value: k, label: STRUCTURE_LABELS[k] }))}
          />
        </PanelSection>
      ) : null}
      <PanelSection title="Add an operation" detail={`${operations.length} of ${MAX_OPERATIONS}`}>
        <SegmentedControl accessibilityLabel="Operation" value={currentOp} onChange={setOp} options={ops.map((o) => ({ value: o, label: o[0]!.toUpperCase() + o.slice(1) }))} />
        <View style={styles.addRow}>
          {needsValue ? (
            <TextField label="Value" value={value} onChangeText={setValue} keyboardType="numbers-and-punctuation" containerStyle={{ flex: 1 }} error={valueOk ? null : 'Whole number'} />
          ) : (
            <View style={{ flex: 1 }} />
          )}
          <Button
            label="Add"
            icon={Plus}
            variant="primary"
            disabled={!valueOk || operations.length >= MAX_OPERATIONS}
            onPress={() => {
              const next = [...operations, needsValue ? { op: currentOp, value: n } : { op: currentOp }];
              setOps(next);
            }}
          />
        </View>
      </PanelSection>
      <PanelSection title="Operations">
        <View style={styles.chips}>
          {operations.map((o, i) => {
            const current = frame.opIndex === i;
            return (
              <View key={i} style={[styles.chip, { borderColor: current ? colors.primary : colors.hairline, backgroundColor: colors.raised }]}>
                <Text variant="mono" tone={current ? 'accent' : 'primary'}>
                  {describeOperation(o)}
                </Text>
                <IconButton icon={X} label={`Remove ${describeOperation(o)}`} size={28} onPress={() => setOps(operations.filter((_, j) => j !== i))} />
              </View>
            );
          })}
        </View>
        <Button label="Clear all" icon={Trash2} size="sm" variant="ghost" disabled={!operations.length} onPress={() => setOps([])} />
      </PanelSection>
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

const styles = StyleSheet.create({
  stage: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[5], minHeight: 160, justifyContent: 'center' },
  node: { minWidth: NODE, height: NODE, paddingHorizontal: space[2], borderRadius: radius.sm, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  base: { width: 72, height: 2, borderRadius: 1, marginTop: space[1] },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  addRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space[1], paddingLeft: space[3], borderRadius: radius.md, borderWidth: 1 },
});
