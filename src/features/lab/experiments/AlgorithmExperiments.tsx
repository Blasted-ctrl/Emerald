import { Canvas, Path, Skia, type SkPathBuilder } from '@shopify/react-native-skia';
import { Minus, Plus, Trash2, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { Button, IconButton, SegmentedControl, Text, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { formatItems, knapsackTable, lcsTable, parseItems, type DpResult } from '../engines/dp';
import { circleLayout, formatEdges, parseEdges, runGraph, type GraphStep } from '../engines/graph';
import { runHash, SCHEME_LABELS, type HashFrame } from '../engines/hashing';
import { DEFINITIONS, FUNCTION_LABELS, layoutCallTree, runRecursion, type CallNode } from '../engines/recursion';
import {
  LIMITS,
  RECURSION_LIMITS,
  RECURSIVE_FUNCTIONS,
  type DpViz,
  type GraphAlgorithm,
  type GraphViz,
  type HashOperation,
  type HashScheme,
  type HashTableViz,
  type RecursionViz,
} from '../schema';
import { ExperimentFrame, PanelSection, Readout } from '../ui/Panel';
import { PlayerControls, useStepPlayer } from '../ui/Player';
import { HIDDEN_TEXT, type ExperimentProps } from './shared';

/** Minus, value, plus: for small whole-number settings. */
function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <View style={styles.stepper}>
      <IconButton icon={Minus} label={`Decrease ${label}`} size={36} disabled={value <= min} onPress={() => onChange(Math.max(min, value - 1))} />
      <Text variant="mono" tabular style={styles.stepperValue} accessibilityLabel={`${label} ${value}`}>
        {value}
      </Text>
      <IconButton icon={Plus} label={`Increase ${label}`} size={36} disabled={value >= max} onPress={() => onChange(Math.min(max, value + 1))} />
    </View>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---- Graph search -------------------------------------------------------------------------------

const ALGORITHMS: { value: GraphAlgorithm; label: string }[] = [
  { value: 'bfs', label: 'BFS' },
  { value: 'dfs', label: 'DFS' },
  { value: 'dijkstra', label: 'Dijkstra' },
];
const FRONTIER_NAMES: Record<GraphAlgorithm, string> = { bfs: 'Queue', dfs: 'Call stack', dijkstra: 'Unfinished' };
const G_NODE = 40;

function addEdge(b: SkPathBuilder, x1: number, y1: number, x2: number, y2: number, arrow: boolean) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < G_NODE) return;
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const r = G_NODE / 2 + 2;
  const ax = x1 + ux * r;
  const ay = y1 + uy * r;
  const bx = x2 - ux * r;
  const by = y2 - uy * r;
  b.moveTo(ax, ay).lineTo(bx, by);
  if (arrow) {
    const c = Math.cos(0.45);
    const s = Math.sin(0.45);
    b.moveTo(bx, by).lineTo(bx - 10 * (ux * c - uy * s), by - 10 * (uy * c + ux * s));
    b.moveTo(bx, by).lineTo(bx - 10 * (ux * c + uy * s), by - 10 * (uy * c - ux * s));
  }
}

function GraphCanvas({
  viz,
  step,
  path,
  hidden,
  height,
}: {
  viz: GraphViz;
  step: GraphStep;
  path: string[] | null;
  hidden: boolean;
  height: number;
}) {
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const { nodes, edges, directed, algorithm, start, target } = viz.params;
  const pos = useMemo(() => {
    const r = Math.max(40, Math.min(w, height) / 2 - G_NODE / 2 - 18);
    const m = new Map<string, { x: number; y: number }>();
    circleLayout(nodes.length).forEach((p, i) => m.set(nodes[i]!, { x: w / 2 + p.x * r, y: height / 2 + p.y * r }));
    return m;
  }, [nodes, w, height]);

  const same = (a: { from: string; to: string }, from: string, to: string) => (a.from === from && a.to === to) || (!directed && a.from === to && a.to === from);
  const onPath = (from: string, to: string) => {
    if (!path) return false;
    for (let i = 1; i < path.length; i++) if (same({ from: path[i - 1]!, to: path[i]! }, from, to)) return true;
    return false;
  };
  const paths = useMemo(() => {
    const plain = Skia.PathBuilder.Make();
    const tree = Skia.PathBuilder.Make();
    const best = Skia.PathBuilder.Make();
    const current = Skia.PathBuilder.Make();
    for (const e of edges) {
      const a = pos.get(e.from);
      const c = pos.get(e.to);
      if (!a || !c) continue;
      const isTree = !hidden && (step.prev[e.to] === e.from || (!directed && step.prev[e.from] === e.to));
      const b = hidden ? plain : step.edge && same(step.edge, e.from, e.to) ? current : onPath(e.from, e.to) ? best : isTree ? tree : plain;
      addEdge(b, a.x, a.y, c.x, c.y, directed);
    }
    return { plain: plain.build(), tree: tree.build(), best: best.build(), current: current.build() };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edges, pos, step, path, hidden, directed]);

  const discovered = new Set(step.discovered);
  const finished = new Set(step.finished);
  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
      style={{ height }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Graph with ${plural(nodes.length, 'node')} and ${plural(edges.length, 'edge')}${hidden ? '' : `. ${step.note}`}`}
    >
      {w > 0 ? (
        <>
          <Canvas style={StyleSheet.absoluteFill}>
            <Path path={paths.plain} color={colors.hairlineStrong} style="stroke" strokeWidth={1.5} />
            <Path path={paths.tree} color={colors.textMuted} style="stroke" strokeWidth={2} />
            <Path path={paths.best} color={colors.primary} style="stroke" strokeWidth={3.5} strokeCap="round" />
            <Path path={paths.current} color={colors.accent} style="stroke" strokeWidth={3} strokeCap="round" />
          </Canvas>
          {algorithm === 'dijkstra'
            ? edges.map((e, i) => {
                const a = pos.get(e.from)!;
                const c = pos.get(e.to)!;
                // Offset the weight to the left of the edge's direction so it does not sit on the line.
                const len = Math.hypot(c.x - a.x, c.y - a.y) || 1;
                const ox = (-(c.y - a.y) / len) * 10;
                const oy = ((c.x - a.x) / len) * 10;
                return (
                  <Text
                    key={`w${i}`}
                    variant="mono"
                    tone="secondary"
                    tabular
                    style={[styles.weight, { left: (a.x + c.x) / 2 + ox - 14, top: (a.y + c.y) / 2 + oy - 9, backgroundColor: colors.surface }]}
                  >
                    {e.weight}
                  </Text>
                );
              })
            : null}
          {nodes.map((n) => {
            const p = pos.get(n)!;
            const isCurrent = !hidden && step.current === n;
            const isFinished = !hidden && finished.has(n);
            const isSeen = !hidden && discovered.has(n);
            const d = step.dist[n];
            return (
              <View key={n} style={{ position: 'absolute', left: p.x - G_NODE / 2, top: p.y - G_NODE / 2, alignItems: 'center' }}>
                <View
                  style={[
                    styles.gnode,
                    {
                      borderColor: isCurrent || isSeen ? colors.primary : colors.hairlineStrong,
                      backgroundColor: isCurrent ? colors.primary : isFinished ? colors.accentSoft : colors.surface,
                      borderWidth: n === start || n === target ? 2.5 : 1.5,
                    },
                  ]}
                >
                  <Text variant="mono" tone={isCurrent ? 'onPrimary' : 'primary'}>
                    {n}
                  </Text>
                </View>
                {!hidden && d !== undefined && Number.isFinite(d) ? (
                  <Text variant="mono" tone="accent" tabular style={styles.dist}>
                    {d}
                  </Text>
                ) : null}
                {n === start || n === target ? (
                  <Text variant="caption" tone="muted" style={styles.role}>
                    {n === start && n === target ? 'start, target' : n === start ? 'start' : 'target'}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </>
      ) : null}
    </View>
  );
}

export function GraphExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<GraphViz>) {
  const { colors } = useTheme();
  const { algorithm, directed, nodes, edges, start, target } = viz.params;
  const trace = useMemo(() => runGraph(algorithm, { directed, nodes, edges }, start, target), [algorithm, directed, nodes, edges, start, target]);
  const player = useStepPlayer(trace.steps.length, 650);
  const k = hidden ? 0 : compact ? trace.steps.length - 1 : player.index;
  const step = trace.steps[k]!;
  const last = k === trace.steps.length - 1;
  const [draft, setDraft] = useState(formatEdges(nodes, edges));
  const parsed = parseEdges(draft, directed);

  const set = (patch: Partial<GraphViz['params']>) => {
    player.reset();
    onChange({ ...viz, params: { ...viz.params, ...patch } });
  };
  const setDirected = (d: boolean) => {
    if (d || directed === d) return set({ directed: d });
    // Going undirected: keep the first of any A-B / B-A pair.
    const seen = new Set<string>();
    const kept = edges.filter((e) => {
      const key = e.from < e.to ? `${e.from}>${e.to}` : `${e.to}>${e.from}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    setDraft(formatEdges(nodes, kept));
    set({ directed: false, edges: kept });
  };

  const frontierText = step.frontier.length
    ? step.frontier.map((n) => (algorithm === 'dijkstra' ? `${n} ${step.dist[n]}` : n)).join(algorithm === 'dijkstra' ? ', ' : ' ')
    : 'empty';

  const canvas = (
    <View style={{ gap: space[4] }}>
      <View style={[styles.stage, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
        <GraphCanvas viz={viz} step={step} path={last && !hidden ? trace.path : null} hidden={hidden} height={compact ? 240 : 320} />
      </View>
      {!compact ? (
        <>
          {!hidden ? (
            <View style={styles.infoRow}>
              <Text variant="mono" tone="secondary" style={{ fontSize: 13 }}>
                {`${FRONTIER_NAMES[algorithm]}: ${frontierText}`}
              </Text>
              <Text variant="mono" tone="muted" style={{ fontSize: 13 }}>
                {`Visited: ${step.order.join(' ') || '-'}`}
              </Text>
            </View>
          ) : null}
          <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
            {hidden ? HIDDEN_TEXT : step.note}
          </Text>
          <PlayerControls player={player} position={`Step ${k} of ${trace.steps.length - 1}`} progress={trace.steps.length > 1 ? k / (trace.steps.length - 1) : 1} disabled={hidden} />
        </>
      ) : null}
    </View>
  );

  const nodeOptions = nodes.map((n) => ({ value: n, label: n }));
  const panel = (
    <>
      <PanelSection title="Algorithm">
        <SegmentedControl accessibilityLabel="Algorithm" value={algorithm} onChange={(a) => set({ algorithm: a })} options={ALGORITHMS} />
        <SegmentedControl
          accessibilityLabel="Edge direction"
          value={directed ? 'd' : 'u'}
          onChange={(d) => setDirected(d === 'd')}
          options={[
            { value: 'u', label: 'Undirected' },
            { value: 'd', label: 'Directed' },
          ]}
        />
      </PanelSection>
      <PanelSection title="Start">
        <SegmentedControl accessibilityLabel="Start node" value={start} onChange={(s) => set({ start: s })} options={nodeOptions} />
      </PanelSection>
      <PanelSection title="Target">
        <SegmentedControl accessibilityLabel="Target node" value={target} onChange={(t) => set({ target: t })} options={nodeOptions} />
      </PanelSection>
      <PanelSection title="Edges" detail={`${edges.length} of ${LIMITS.graphEdges}`}>
        <TextField
          label={directed ? 'From-to weight, e.g. A-B 4' : 'Node-node weight, e.g. A-B 4'}
          value={draft}
          autoCapitalize="characters"
          autoCorrect={false}
          multiline
          error={parsed.ok ? null : parsed.error}
          helper={`Up to ${LIMITS.graphNodes} nodes. Weights 0 to ${LIMITS.edgeWeight}, used by Dijkstra.`}
          onChangeText={(s) => {
            setDraft(s);
            const p = parseEdges(s, directed);
            if (p.ok) {
              set({
                nodes: p.nodes,
                edges: p.edges,
                start: p.nodes.includes(start) ? start : p.nodes[0]!,
                target: p.nodes.includes(target) ? target : p.nodes[p.nodes.length - 1]!,
              });
            }
          }}
        />
      </PanelSection>
      {!hidden ? (
        <PanelSection title={algorithm === 'bfs' ? 'Edges from start' : algorithm === 'dfs' ? 'Depth in the DFS tree' : 'Distances'}>
          <Readout
            rows={[
              ...(last
                ? [
                    {
                      label: algorithm === 'dijkstra' ? `Shortest distance to ${target}` : algorithm === 'bfs' ? `Fewest edges to ${target}` : 'Last visited',
                      value:
                        algorithm === 'dfs'
                          ? (trace.order.at(-1) ?? '-')
                          : trace.path
                            ? String(algorithm === 'dijkstra' ? trace.distance : trace.hops)
                            : 'unreachable',
                      key: true,
                    },
                  ]
                : []),
              ...nodes.map((n) => {
                const d = step.dist[n]!;
                const via = step.prev[n];
                return { label: n, value: Number.isFinite(d) ? `${d}${via ? `  via ${via}` : ''}` : '∞' };
              }),
            ]}
          />
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- Hash table -----------------------------------------------------------------------------

const SCHEMES: { value: HashScheme; label: string }[] = [
  { value: 'chaining', label: 'Chaining' },
  { value: 'linear', label: 'Linear' },
  { value: 'quadratic', label: 'Quadratic' },
];
const HASH_OPS: { value: HashOperation['op']; label: string }[] = [
  { value: 'insert', label: 'Insert' },
  { value: 'search', label: 'Search' },
  { value: 'delete', label: 'Delete' },
];

function HashSlots({ frame, scheme, size, hidden, currentKey }: { frame: HashFrame; scheme: HashScheme; size: number; hidden: boolean; currentKey: number | null }) {
  const { colors } = useTheme();
  const probed = hidden ? [] : frame.probes;
  const lastProbe = probed.length ? probed[probed.length - 1] : null;
  return (
    <View style={{ gap: space[1] }}>
      {Array.from({ length: size }, (_, i) => {
        const order = probed.indexOf(i);
        const isResult = !hidden && frame.result === i;
        const isProbe = order >= 0;
        const box = (content: string, active: boolean, muted: boolean, key?: string) => (
          <View
            key={key}
            style={[
              styles.hcell,
              {
                borderColor: isResult || active ? colors.primary : colors.hairlineStrong,
                backgroundColor: isResult && active ? colors.primary : active ? colors.accentSoft : colors.surface,
              },
            ]}
          >
            <Text variant="mono" tabular tone={isResult && active ? 'onPrimary' : muted ? 'muted' : 'primary'}>
              {content}
            </Text>
          </View>
        );
        let cells;
        if (scheme === 'chaining') {
          const chain = frame.snapshot.chains[i] ?? [];
          cells = chain.length ? (
            chain.map((key, j) => box(String(key), !hidden && ((isProbe && frame.entry === j) || (isResult && key === currentKey)), false, `${i}-${j}`))
          ) : (
            <Text variant="caption" tone="muted">
              empty list
            </Text>
          );
        } else {
          const s = frame.snapshot.slots[i]!;
          cells = box(s.state === 'key' ? String(s.key) : s.state === 'tombstone' ? 'del' : '·', isProbe && (i === lastProbe || isResult), s.state !== 'key');
        }
        return (
          <View key={i} style={styles.hrow} accessible accessibilityLabel={`Slot ${i}${isProbe ? `, probe ${order + 1}` : ''}`}>
            <Text variant="mono" tone="muted" tabular style={styles.hindex}>
              {i}
            </Text>
            <View style={styles.hcells}>{cells}</View>
            {isProbe && scheme !== 'chaining' ? (
              <Text variant="caption" tone="accent">
                {`probe ${order + 1}`}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

export function HashTableExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<HashTableViz>) {
  const { colors } = useTheme();
  const { size, scheme, operations } = viz.params;
  const trace = useMemo(() => runHash(size, scheme, operations), [size, scheme, operations]);
  const player = useStepPlayer(trace.frames.length, 600);
  const k = hidden ? 0 : compact ? trace.frames.length - 1 : player.index;
  const frame = trace.frames[k]!;
  const [op, setOp] = useState<HashOperation['op']>('insert');
  const [keyText, setKeyText] = useState('17');
  const key = Number(keyText);
  const keyOk = keyText.trim() !== '' && Number.isInteger(key) && key >= 0 && key <= LIMITS.hashKey;

  const setParams = (patch: Partial<HashTableViz['params']>) => {
    player.reset();
    onChange({ ...viz, params: { ...viz.params, ...patch } });
  };
  // Results of operations already finished at this frame.
  const done = trace.results.slice(0, frame.opIndex + (frame.done ? 1 : 0));
  const live = scheme === 'chaining' ? frame.snapshot.chains.reduce((n, c) => n + c.length, 0) : frame.snapshot.slots.filter((s) => s.state === 'key').length;
  const current = frame.opIndex >= 0 ? operations[frame.opIndex] : null;
  const sizes = [...new Set([5, 7, 8, 11, 13, 17, size])].sort((a, b) => a - b);

  const canvas = (
    <View style={{ gap: space[4] }}>
      <View style={[styles.stage, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
        <Text variant="mono" tone="secondary" style={{ fontSize: 13 }}>
          {hidden || !current ? `h(k) = k mod ${size}` : `${current.op} ${current.key}:  h = ${current.key} mod ${size} = ${current.key % size}`}
        </Text>
        <HashSlots frame={frame} scheme={scheme} size={size} hidden={hidden} currentKey={current?.key ?? null} />
      </View>
      {!compact ? (
        <>
          <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
            {hidden ? HIDDEN_TEXT : frame.note}
          </Text>
          <PlayerControls player={player} position={`Step ${k} of ${trace.frames.length - 1}`} progress={trace.frames.length > 1 ? k / (trace.frames.length - 1) : 1} disabled={hidden} />
        </>
      ) : null}
    </View>
  );

  const panel = (
    <>
      <PanelSection title="Table">
        <SegmentedControl accessibilityLabel="Collision scheme" value={scheme} onChange={(s) => setParams({ scheme: s })} options={SCHEMES} />
        <SegmentedControl accessibilityLabel="Table size" value={size} onChange={(s) => setParams({ size: s })} options={sizes.map((s) => ({ value: s, label: String(s) }))} />
      </PanelSection>
      <PanelSection title="Add an operation" detail={`${operations.length} of ${LIMITS.hashOperations}`}>
        <SegmentedControl accessibilityLabel="Operation" value={op} onChange={setOp} options={HASH_OPS} />
        <View style={styles.addRow}>
          <TextField
            label="Key"
            value={keyText}
            onChangeText={setKeyText}
            keyboardType="number-pad"
            containerStyle={{ flex: 1 }}
            error={keyOk ? null : `Whole number 0 to ${LIMITS.hashKey}`}
          />
          <Button
            label="Add"
            icon={Plus}
            variant="primary"
            disabled={!keyOk || operations.length >= LIMITS.hashOperations}
            onPress={() => setParams({ operations: [...operations, { op, key }] })}
          />
        </View>
      </PanelSection>
      <PanelSection title="Operations">
        <View style={styles.chips}>
          {operations.map((o, i) => {
            const isCurrent = frame.opIndex === i;
            return (
              <View key={i} style={[styles.chip, { borderColor: isCurrent ? colors.primary : colors.hairline, backgroundColor: colors.raised }]}>
                <Text variant="mono" tone={isCurrent ? 'accent' : 'primary'}>
                  {`${o.op} ${o.key}`}
                </Text>
                <IconButton icon={X} label={`Remove ${o.op} ${o.key}`} size={28} onPress={() => setParams({ operations: operations.filter((_, j) => j !== i) })} />
              </View>
            );
          })}
        </View>
        <Button label="Clear all" icon={Trash2} size="sm" variant="ghost" disabled={!operations.length} onPress={() => setParams({ operations: [] })} />
      </PanelSection>
      {!hidden ? (
        <PanelSection title={SCHEME_LABELS[scheme]}>
          <Readout
            rows={[
              { label: 'Insertions that collided', value: `${done.filter((r) => r.collision).length} / ${trace.collisions}`, key: true },
              { label: 'Load factor', value: (live / size).toFixed(2) },
              { label: 'Probes this operation', value: String(frame.probes.length) },
              { label: 'Probes so far', value: `${done.reduce((n, r) => n + r.probes.length, 0)} / ${trace.totalProbes}` },
            ]}
          />
          <Text variant="caption" tone="muted">
            {scheme === 'chaining' ? 'A probe is one list entry compared.' : 'A probe is one slot examined. "del" marks a tombstone.'}
          </Text>
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- Recursion ------------------------------------------------------------------------------

const R_ROW = 60;
const R_BOX = 30;

function CallTree({ nodes, k, current, stack, hidden, col }: { nodes: readonly CallNode[]; k: number; current: number | null; stack: readonly number[]; hidden: boolean; col: number }) {
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const layout = useMemo(() => layoutCallTree(nodes), [nodes]);
  const contentW = Math.max(w, layout.columns * col);
  const offset = (contentW - layout.columns * col) / 2;
  const px = (id: number) => offset + (layout.x[id]! + 0.5) * col;
  const py = (id: number) => R_BOX / 2 + 6 + layout.y[id]! * R_ROW;
  const visible = (nd: CallNode) => !hidden && nd.callAt < k;
  const edges = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    for (const nd of nodes) {
      if (nd.parent == null || !(!hidden && nd.callAt < k)) continue;
      b.moveTo(px(nd.parent), py(nd.parent) + R_BOX / 2).lineTo(px(nd.id), py(nd.id) - R_BOX / 2);
    }
    return b.build();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, k, hidden, contentW, col]);
  const onStack = new Set(stack);
  const height = Math.max(1, layout.levels) * R_ROW + 12;
  return (
    <View onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ width: contentW, height }}>
            <Canvas style={StyleSheet.absoluteFill}>
              <Path path={edges} color={colors.hairlineStrong} style="stroke" strokeWidth={1.25} />
            </Canvas>
            {nodes.filter(visible).map((nd) => {
              const returned = nd.returnAt < k;
              const isCurrent = nd.id === current;
              return (
                <View key={nd.id} style={{ position: 'absolute', left: px(nd.id) - (col - 6) / 2, top: py(nd.id) - R_BOX / 2, width: col - 6, alignItems: 'center' }}>
                  <View
                    style={[
                      styles.rbox,
                      {
                        borderStyle: nd.memo ? 'dashed' : 'solid',
                        borderColor: isCurrent || onStack.has(nd.id) ? colors.primary : colors.hairlineStrong,
                        backgroundColor: isCurrent ? colors.primary : onStack.has(nd.id) ? colors.accentSoft : colors.surface,
                      },
                    ]}
                  >
                    <Text variant="mono" numberOfLines={1} tone={isCurrent ? 'onPrimary' : 'primary'} style={{ fontSize: 11 }}>
                      {nd.label}
                    </Text>
                  </View>
                  {returned ? (
                    <Text variant="mono" tone={nd.memo ? 'accent' : 'muted'} numberOfLines={1} style={{ fontSize: 10 }}>
                      {`= ${nd.value}${nd.memo ? ' memo' : ''}`}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        </ScrollView>
      ) : null}
    </View>
  );
}

function Pegs({ pegs }: { pegs: readonly (readonly number[])[] }) {
  const { colors } = useTheme();
  const most = Math.max(1, ...pegs.map((p) => p.length), ...pegs.flat());
  return (
    <View style={styles.pegs} accessible accessibilityLabel={pegs.map((p, i) => `Peg ${'ABC'[i]}: ${p.length ? p.join(', ') : 'empty'}`).join('. ')}>
      {pegs.map((p, i) => (
        <View key={i} style={[styles.peg, { height: most * 12 + 44 }]}>
          <View style={[styles.pole, { backgroundColor: colors.hairlineStrong, height: most * 12 + 16 }]} />
          <View style={styles.disks}>
            {[...p].reverse().map((d) => (
              <View key={d} style={[styles.disk, { width: 18 + (d / most) * 70, backgroundColor: colors.primary }]} />
            ))}
          </View>
          <Text variant="mono" tone="muted">
            {'ABC'[i]}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function RecursionExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<RecursionViz>) {
  const { colors } = useTheme();
  const { fn, n, memo } = viz.params;
  const trace = useMemo(() => runRecursion(fn, n, memo && fn === 'fibonacci'), [fn, n, memo]);
  // Frame 0 is before the first call; frame k shows the state after event k.
  const player = useStepPlayer(trace.events.length + 1, 450);
  const k = hidden ? 0 : compact ? trace.events.length : player.index;
  const event = k > 0 ? trace.events[k - 1]! : null;
  const stack = event?.stack ?? [];
  const lim = RECURSION_LIMITS[fn];
  const initialPegs = fn === 'hanoi' ? [Array.from({ length: n }, (_, i) => n - i), [], []] : null;
  const callsSoFar = trace.nodes.filter((nd) => nd.callAt < k).length;
  const depthSoFar = trace.events.slice(0, k).reduce((m, e) => Math.max(m, e.stack.length), 0);

  const setParams = (patch: Partial<RecursionViz['params']>) => {
    player.reset();
    const next = { ...viz.params, ...patch };
    const l = RECURSION_LIMITS[next.fn];
    next.n = Math.min(l.max, Math.max(l.min, next.n));
    onChange({ ...viz, params: next });
  };

  const canvas = (
    <View style={{ gap: space[4] }}>
      <View style={[styles.stage, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
        <Text variant="mono" tone="secondary" style={{ fontSize: 13 }}>
          {DEFINITIONS[fn]}
        </Text>
        {hidden ? (
          <Text variant="body" tone="muted">
            The call tree appears when you run.
          </Text>
        ) : (
          <CallTree nodes={trace.nodes} k={k} current={event?.node ?? null} stack={stack} hidden={hidden} col={fn === 'hanoi' ? 100 : 64} />
        )}
      </View>
      {!compact ? (
        <View style={styles.recRow}>
          <View style={[styles.stackBox, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
            <Text variant="label" tone="secondary">
              Call stack, top first
            </Text>
            {!hidden && stack.length ? (
              [...stack].reverse().map((id, i) => (
                <View key={id} style={[styles.frame, { borderColor: i === 0 ? colors.primary : colors.hairlineStrong, backgroundColor: i === 0 ? colors.accentSoft : colors.surface }]}>
                  <Text variant="mono" style={{ fontSize: 12 }} numberOfLines={1}>
                    {trace.nodes[id]!.label}
                  </Text>
                  <Text variant="caption" tone="muted">
                    waiting
                  </Text>
                </View>
              ))
            ) : (
              <Text variant="caption" tone="muted">
                {hidden ? 'Hidden' : k === 0 ? 'Empty: nothing called yet' : 'Empty: every call has returned'}
              </Text>
            )}
          </View>
          {fn === 'hanoi' ? <Pegs pegs={(!hidden && event?.pegs) || initialPegs!} /> : null}
        </View>
      ) : null}
      {!compact ? (
        <>
          <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
            {hidden ? HIDDEN_TEXT : (event?.note ?? 'Ready. Step forward to make the first call.')}
          </Text>
          <PlayerControls player={player} position={`Event ${k} of ${trace.events.length}`} progress={trace.events.length ? k / trace.events.length : 1} disabled={hidden} />
        </>
      ) : null}
    </View>
  );

  const panel = (
    <>
      <PanelSection title="Function">
        <SegmentedControl
          accessibilityLabel="Recursive function"
          value={fn}
          onChange={(f) => setParams({ fn: f })}
          options={RECURSIVE_FUNCTIONS.map((f) => ({ value: f, label: FUNCTION_LABELS[f] }))}
        />
      </PanelSection>
      <PanelSection title="n" detail={`${lim.min} to ${lim.max}`}>
        <Stepper label="n" value={n} min={lim.min} max={lim.max} onChange={(v) => setParams({ n: v })} />
      </PanelSection>
      {fn === 'fibonacci' ? (
        <PanelSection title="Memoisation">
          <SegmentedControl
            accessibilityLabel="Memoisation"
            value={memo ? 'on' : 'off'}
            onChange={(m) => setParams({ memo: m === 'on' })}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'on', label: 'On' },
            ]}
          />
        </PanelSection>
      ) : null}
      {!hidden ? (
        <PanelSection title="Counts so far">
          <Readout
            rows={[
              { label: 'Calls', value: `${callsSoFar} / ${trace.calls}`, key: true },
              { label: 'Deepest stack', value: `${depthSoFar} / ${trace.maxDepth}` },
              ...(fn === 'fibonacci' && memo ? [{ label: 'Answered from the memo', value: String(trace.memoHits) }] : []),
              ...(fn === 'hanoi' ? [{ label: 'Moves', value: `${trace.events.slice(0, k).filter((e) => e.kind === 'move').length} / ${trace.moves.length}` }] : []),
              { label: 'Result', value: k >= trace.events.length ? trace.value : '-' },
            ]}
          />
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- Dynamic programming --------------------------------------------------------------------

const D_CELL = 36;
const D_LABEL = 44;

function DpTable({ result, k, hidden }: { result: DpResult; k: number; hidden: boolean }) {
  const { colors } = useTheme();
  const stepAt = useMemo(() => {
    const m = new Map<string, number>();
    result.steps.forEach((s, i) => m.set(`${s.cell[0]},${s.cell[1]}`, i));
    return m;
  }, [result]);
  const step = !hidden && k > 0 && k <= result.steps.length ? result.steps[k - 1]! : null;
  const traced = !hidden && k > result.steps.length;
  const deps = new Set(step?.deps.map(([r, c]) => `${r},${c}`) ?? []);
  const path = new Set(traced ? result.path.map(([r, c]) => `${r},${c}`) : []);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View>
        <View style={styles.drow}>
          <View style={{ width: D_LABEL }} />
          {result.colLabels.map((l, c) => (
            <Text key={c} variant="mono" tone="muted" align="center" style={{ width: D_CELL, fontSize: 12 }}>
              {l}
            </Text>
          ))}
        </View>
        {result.values.map((row, r) => (
          <View key={r} style={styles.drow}>
            <Text variant="mono" tone="muted" numberOfLines={1} style={{ width: D_LABEL, fontSize: 12 }}>
              {result.rowLabels[r]}
            </Text>
            {row.map((v, c) => {
              const key = `${r},${c}`;
              const idx = stepAt.get(key);
              const filled = idx === undefined || (!hidden && idx < k);
              const isCurrent = step != null && step.cell[0] === r && step.cell[1] === c;
              const isDep = deps.has(key);
              const onPath = path.has(key);
              return (
                <View
                  key={c}
                  style={[
                    styles.dcell,
                    {
                      borderColor: isCurrent || onPath ? colors.primary : colors.hairline,
                      backgroundColor: isCurrent ? colors.primary : isDep || onPath ? colors.accentSoft : colors.surface,
                      borderWidth: onPath ? 1.5 : StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  <Text variant="mono" tabular tone={isCurrent ? 'onPrimary' : idx === undefined ? 'muted' : 'primary'} style={{ fontSize: 13 }}>
                    {filled ? String(v) : ''}
                  </Text>
                </View>
              );
            })}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const DP_OPTIONS = [
  { value: 'lcs' as const, label: 'LCS' },
  { value: 'knapsack' as const, label: '0/1 knapsack' },
];
const textOk = (s: string) => /^[A-Za-z0-9]*$/.test(s) && s.length <= LIMITS.dpString;

export function DpExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<DpViz>) {
  const { colors } = useTheme();
  const { problem, a, b, weights, values, capacity } = viz.params;
  const result = useMemo(() => (problem === 'lcs' ? lcsTable(a, b) : knapsackTable(weights, values, capacity)), [problem, a, b, weights, values, capacity]);
  // Frame 0: only base cells; then one frame per cell; the last frame shows the traceback.
  const player = useStepPlayer(result.steps.length + 2, 350);
  const k = hidden ? 0 : compact ? result.steps.length + 1 : player.index;
  const step = k > 0 && k <= result.steps.length ? result.steps[k - 1]! : null;
  const traced = k > result.steps.length;
  const [itemsDraft, setItemsDraft] = useState(formatItems(weights, values));
  const items = parseItems(itemsDraft, LIMITS.dpItems, LIMITS.dpWeight, LIMITS.dpValue);

  const setParams = (patch: Partial<DpViz['params']>) => {
    player.reset();
    onChange({ ...viz, params: { ...viz.params, ...patch } });
  };
  const answerText =
    problem === 'lcs'
      ? `Length ${result.answer}${result.lcs ? `: ${result.lcs}` : ''}`
      : `Value ${result.answer}${result.items.length ? `, items ${result.items.map((i) => i + 1).join(', ')}` : ''}`;
  const note = hidden
    ? HIDDEN_TEXT
    : traced
      ? `Trace back from the last cell: ${answerText}.`
      : step
        ? step.note
        : problem === 'lcs'
          ? 'Row 0 and column 0 compare with an empty string, so they are 0. Step forward to fill the table.'
          : 'Row 0 uses no items, so every capacity is worth 0. Step forward to fill the table.';

  const canvas = (
    <View style={{ gap: space[4] }}>
      <View style={[styles.stage, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
        <Text variant="mono" tone="secondary" style={{ fontSize: 13 }}>
          {problem === 'lcs'
            ? 'L[i][j] = L[i-1][j-1] + 1 if a_i = b_j, else max(L[i-1][j], L[i][j-1])'
            : 'K[i][w] = max(K[i-1][w], K[i-1][w - w_i] + v_i) when item i fits'}
        </Text>
        {problem === 'knapsack' ? (
          <Text variant="caption" tone="muted">
            Rows are items as weight/value; columns are capacities.
          </Text>
        ) : null}
        <DpTable result={result} k={k} hidden={hidden} />
      </View>
      {!compact ? (
        <>
          <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
            {note}
          </Text>
          <PlayerControls
            player={player}
            position={traced ? 'Traceback' : `Cell ${Math.min(k, result.steps.length)} of ${result.steps.length}`}
            progress={k / (result.steps.length + 1)}
            disabled={hidden}
          />
        </>
      ) : null}
    </View>
  );

  const panel = (
    <>
      <PanelSection title="Problem">
        <SegmentedControl accessibilityLabel="Problem" value={problem} onChange={(p) => setParams({ problem: p })} options={DP_OPTIONS} />
      </PanelSection>
      {problem === 'lcs' ? (
        <PanelSection title="Strings">
          <DraftField label="a (rows)" value={a} onCommit={(s) => setParams({ a: s })} />
          <DraftField label="b (columns)" value={b} onCommit={(s) => setParams({ b: s })} />
        </PanelSection>
      ) : (
        <PanelSection title="Items" detail={`${weights.length} of ${LIMITS.dpItems}`}>
          <TextField
            label="Weight:value, separated by commas"
            value={itemsDraft}
            autoCorrect={false}
            keyboardType="numbers-and-punctuation"
            error={items.ok ? null : items.error}
            onChangeText={(s) => {
              setItemsDraft(s);
              const p = parseItems(s, LIMITS.dpItems, LIMITS.dpWeight, LIMITS.dpValue);
              if (p.ok) setParams({ weights: p.weights, values: p.values });
            }}
          />
          <Text variant="label" tone="secondary">
            Capacity
          </Text>
          <Stepper label="capacity" value={capacity} min={1} max={LIMITS.dpCapacity} onChange={(c) => setParams({ capacity: c })} />
        </PanelSection>
      )}
      {!hidden ? (
        <PanelSection title="Answer">
          <Readout
            rows={[
              { label: problem === 'lcs' ? 'LCS length' : 'Best value', value: traced ? String(result.answer) : '-', key: true },
              { label: problem === 'lcs' ? 'One LCS' : 'Items taken', value: traced ? (problem === 'lcs' ? result.lcs || 'empty' : result.items.map((i) => i + 1).join(', ') || 'none') : '-' },
              { label: 'Cells filled', value: `${Math.min(k, result.steps.length)} / ${result.steps.length}` },
            ]}
          />
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

/** A text field that keeps what is typed and commits only valid strings. */
function DraftField({ label, value, onCommit }: { label: string; value: string; onCommit: (s: string) => void }) {
  const [draft, setDraft] = useState(value);
  return (
    <TextField
      label={label}
      value={draft}
      autoCapitalize="characters"
      autoCorrect={false}
      maxLength={LIMITS.dpString + 2}
      error={textOk(draft) ? null : `Letters and digits, at most ${LIMITS.dpString}`}
      onChangeText={(s) => {
        setDraft(s);
        if (textOk(s)) onCommit(s);
      }}
    />
  );
}

const styles = StyleSheet.create({
  stage: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[4], gap: space[3], minHeight: 160 },
  infoRow: { gap: space[1] },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  stepperValue: { minWidth: 32, textAlign: 'center', fontSize: 16 },
  addRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space[1], paddingLeft: space[3], borderRadius: radius.md, borderWidth: 1 },
  gnode: { width: G_NODE, height: G_NODE, borderRadius: G_NODE / 2, alignItems: 'center', justifyContent: 'center' },
  dist: { position: 'absolute', top: -16, right: -14, fontSize: 12 },
  role: { position: 'absolute', top: G_NODE + 1, width: 90, textAlign: 'center' },
  weight: { position: 'absolute', width: 28, textAlign: 'center', fontSize: 12, borderRadius: radius.xs },
  hrow: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 36 },
  hindex: { width: 24, textAlign: 'right' },
  hcells: { flexDirection: 'row', alignItems: 'center', gap: space[1], flexWrap: 'wrap' },
  hcell: { minWidth: 44, height: 32, paddingHorizontal: space[2], borderRadius: radius.sm, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  rbox: { height: R_BOX, maxWidth: '100%', paddingHorizontal: space[1], borderRadius: radius.sm, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  recRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[4], alignItems: 'flex-start' },
  stackBox: { minWidth: 180, flexGrow: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[3], gap: space[1] },
  frame: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: space[2], height: 30 },
  pegs: { flexDirection: 'row', gap: space[3], alignItems: 'flex-end', flexGrow: 1, justifyContent: 'center' },
  peg: { alignItems: 'center', justifyContent: 'flex-end', width: 96, gap: space[1] },
  pole: { position: 'absolute', width: 3, bottom: 22, borderRadius: 2 },
  disks: { alignItems: 'center', gap: 2, justifyContent: 'flex-end' },
  disk: { height: 10, borderRadius: 5 },
  drow: { flexDirection: 'row', alignItems: 'center' },
  dcell: { width: D_CELL, height: D_CELL - 4, alignItems: 'center', justifyContent: 'center' },
});
