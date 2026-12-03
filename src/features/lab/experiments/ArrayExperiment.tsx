import { Shuffle } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { Button, SegmentedControl, Text, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { seededInts } from '../engines/random';
import {
  ALGORITHM_LABELS,
  applyStep,
  arrayTrace,
  describeArrayStep,
  MAX_ARRAY_LENGTH,
  type ArrayAlgorithm,
  type ArrayStep,
} from '../engines/sorting';
import { LIMITS, type SortingViz } from '../schema';
import { ExperimentFrame, PanelSection, Readout } from '../ui/Panel';
import { PlayerControls, useStepPlayer } from '../ui/Player';
import { HIDDEN_TEXT, type ExperimentProps } from './shared';

const SORTS: { value: ArrayAlgorithm; label: string }[] = [
  { value: 'bubble', label: 'Bubble' },
  { value: 'insertion', label: 'Insertion' },
  { value: 'merge', label: 'Merge' },
  { value: 'quick', label: 'Quick' },
];
const SEARCHES: { value: ArrayAlgorithm; label: string }[] = [
  { value: 'linear-search', label: 'Linear' },
  { value: 'binary-search', label: 'Binary' },
];

type Frame = {
  values: number[];
  step: ArrayStep | null;
  settled: ReadonlySet<number>;
  counts: { comparisons: number; swaps: number; writes: number };
  /** Search window and probe after this step. */
  window: { lo: number; hi: number; mid: number } | null;
  found: number | null;
};

/** Snapshot after every step (arrays are at most 32 long, traces about a thousand steps). */
function framesOf(algorithm: ArrayAlgorithm, values: readonly number[], target: number) {
  const trace = arrayTrace(algorithm, values, target);
  const arr = trace.initial.slice();
  const settled = new Set<number>();
  const counts = { comparisons: 0, swaps: 0, writes: 0 };
  let window: Frame['window'] = null;
  let found: number | null = null;
  const frames: Frame[] = [{ values: arr.slice(), step: null, settled: new Set(), counts: { ...counts }, window: null, found: null }];
  for (const step of trace.steps) {
    applyStep(arr, step);
    if (step.type === 'compare' || step.type === 'probe') counts.comparisons++;
    if (step.type === 'swap') counts.swaps++;
    if (step.type === 'write') counts.writes++;
    if (step.type === 'settle') settled.add(step.i);
    if (step.type === 'probe') window = { lo: step.lo, hi: step.hi, mid: step.mid };
    if (step.type === 'found') found = step.i;
    frames.push({ values: arr.slice(), step, settled: new Set(settled), counts: { ...counts }, window, found });
  }
  return { trace, frames };
}

function Bars({ frame, hidden }: { frame: Frame; hidden: boolean }) {
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const n = frame.values.length;
  const max = Math.max(1, ...frame.values.map((v) => Math.abs(v)));
  const gap = n > 20 ? 3 : 6;
  const barW = n ? Math.max(6, (w - gap * (n - 1)) / n) : 0;
  const H = 220;
  const active = new Set<number>();
  const s = frame.step;
  if (s && !hidden) {
    if (s.type === 'compare' || s.type === 'swap') active.add(s.i).add(s.j);
    if (s.type === 'write' || s.type === 'pivot') active.add(s.i);
    if (s.type === 'probe') active.add(s.mid);
  }
  return (
    <View onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)} style={{ height: H + 22 }} accessible accessibilityLabel={`Array ${frame.values.join(', ')}`}>
      {w > 0 ? (
        <View style={[styles.bars, { gap }]}>
          {frame.values.map((v, i) => {
            const isActive = active.has(i);
            const outside = frame.window && !hidden && (i < frame.window.lo || i > frame.window.hi);
            const isFound = frame.found === i && !hidden;
            const settled = frame.settled.has(i) && !hidden;
            const fill = isActive || isFound ? colors.primary : settled ? colors.textMuted : colors.chartMuted;
            return (
              <View key={i} style={{ width: barW, alignItems: 'center', opacity: outside ? 0.3 : 1 }}>
                <View style={[styles.barTrack, { height: H }]}>
                  <View style={{ width: barW, height: Math.max(3, (Math.abs(v) / max) * (H - 18)), backgroundColor: fill, borderRadius: radius.xs }} />
                </View>
                <Text variant="mono" tabular tone={isActive || isFound ? 'accent' : 'muted'} style={{ fontSize: n > 20 ? 9 : 11 }} numberOfLines={1}>
                  {v}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

function parseValues(s: string): number[] | null {
  const parts = s.split(/[\s,]+/).filter((p) => p.length > 0);
  if (!parts.length || parts.length > MAX_ARRAY_LENGTH) return null;
  const nums = parts.map(Number);
  return nums.every((n) => Number.isInteger(n) && Math.abs(n) <= LIMITS.value) ? nums : null;
}

export function ArrayExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<SortingViz>) {
  const { colors } = useTheme();
  const { algorithm, values, target } = viz.params;
  const isSearch = algorithm === 'linear-search' || algorithm === 'binary-search';
  const [draft, setDraft] = useState(values.join(', '));
  const [targetDraft, setTargetDraft] = useState(String(target));
  const [seed, setSeed] = useState(1);
  const { frames, trace } = useMemo(() => framesOf(algorithm, values, target), [algorithm, values, target]);
  const player = useStepPlayer(frames.length, 450);
  const frame = hidden ? frames[0]! : frames[compact ? frames.length - 1 : player.index]!;
  const parsedValues = parseValues(draft);

  const setParams = (p: Partial<SortingViz['params']>) => {
    player.reset();
    onChange({ ...viz, params: { ...viz.params, ...p } });
  };

  const caption = hidden
    ? HIDDEN_TEXT
    : frame.step
      ? describeArrayStep(frame.step, frames[Math.max(0, player.index - 1)]!.values)
      : isSearch
        ? `Looking for ${target}${algorithm === 'binary-search' ? ' in the sorted values' : ''}`
        : 'Start';

  const canvas = (
    <View style={{ gap: space[4] }}>
      <View style={[styles.stage, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
        <Bars frame={frame} hidden={hidden} />
      </View>
      {!compact ? (
        <>
          <Text variant="body" tone="secondary" accessibilityLiveRegion="polite" numberOfLines={2}>
            {caption}
          </Text>
          <PlayerControls player={player} position={`Step ${player.index} of ${frames.length - 1}`} progress={frames.length > 1 ? player.index / (frames.length - 1) : 1} disabled={hidden} />
        </>
      ) : null}
    </View>
  );

  const panel = (
    <>
      <PanelSection title="Algorithm">
        <SegmentedControl accessibilityLabel="Algorithm" value={algorithm} onChange={(a) => setParams({ algorithm: a })} options={isSearch ? SEARCHES : SORTS} />
        <Text variant="small" tone="secondary">
          {ALGORITHM_LABELS[algorithm]}
        </Text>
      </PanelSection>
      <PanelSection title="Values" detail={`${values.length} of ${MAX_ARRAY_LENGTH}`}>
        <TextField
          label="Numbers, separated by commas"
          value={draft}
          keyboardType="numbers-and-punctuation"
          error={parsedValues ? null : `Whole numbers from -${LIMITS.value} to ${LIMITS.value}, at most ${MAX_ARRAY_LENGTH}`}
          onChangeText={(s) => {
            setDraft(s);
            const v = parseValues(s);
            if (v) setParams({ values: v });
          }}
        />
        <Button
          label="Shuffle new values"
          icon={Shuffle}
          size="sm"
          onPress={() => {
            const next = seed + 1;
            setSeed(next);
            const v = seededInts(values.length || 10, 1, isSearch ? 60 : 40, next * 7919);
            setDraft(v.join(', '));
            setParams({ values: v });
          }}
        />
        {isSearch ? (
          <TextField
            label="Target"
            value={targetDraft}
            keyboardType="numbers-and-punctuation"
            onChangeText={(s) => {
              setTargetDraft(s);
              const n = Number(s);
              if (s.trim() && Number.isInteger(n) && Math.abs(n) <= LIMITS.value) setParams({ target: n });
            }}
          />
        ) : null}
      </PanelSection>
      {!hidden ? (
        <PanelSection title="Counts so far">
          <Readout
            rows={[
              { label: isSearch ? 'Probes' : 'Comparisons', value: `${frame.counts.comparisons} / ${trace.stats.comparisons}`, key: true },
              ...(isSearch
                ? [{ label: 'Result', value: player.index === frames.length - 1 ? (trace.foundAt! >= 0 ? `found at ${trace.foundAt}` : 'not found') : '...' }]
                : [
                    { label: 'Swaps', value: `${frame.counts.swaps} / ${trace.stats.swaps}` },
                    ...(algorithm === 'merge' ? [{ label: 'Writes', value: `${frame.counts.writes} / ${trace.stats.writes}` }] : []),
                  ]),
            ]}
          />
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

const styles = StyleSheet.create({
  stage: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[4] },
  bars: { flexDirection: 'row', alignItems: 'flex-end' },
  barTrack: { justifyContent: 'flex-end' },
});
