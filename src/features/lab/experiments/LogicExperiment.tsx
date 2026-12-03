import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { SegmentedControl, Text, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import {
  counterStep,
  dFlipFlopStep,
  DETECT_101,
  parseLogic,
  runFsm,
  srLatchStep,
  sumOfProducts,
  toBits,
  truthTable,
  type Bit,
  type DffState,
  type SrState,
} from '../engines/logic';
import { LIMITS, type LogicMode, type LogicViz } from '../schema';
import { ExperimentFrame, PanelSection, Readout } from '../ui/Panel';
import { PlayerControls, useStepPlayer } from '../ui/Player';
import { type ExperimentProps } from './shared';

const MODES: { value: LogicMode; label: string }[] = [
  { value: 'truth-table', label: 'Table' },
  { value: 'sr-latch', label: 'SR' },
  { value: 'd-flip-flop', label: 'D' },
  { value: 'counter', label: 'Count' },
  { value: 'fsm', label: 'FSM' },
];

const MODE_TITLES: Record<LogicMode, string> = {
  'truth-table': 'Truth table',
  'sr-latch': 'NOR SR latch',
  'd-flip-flop': 'Rising-edge D flip-flop',
  counter: 'Binary counter',
  fsm: 'Moore machine: detect 101',
};

const DEFAULT_INPUTS: Record<LogicMode, string> = {
  'truth-table': '',
  'sr-latch': '10 00 01 00 11 00',
  'd-flip-flop': '1 0 1 1 0 0 1 0',
  counter: '',
  fsm: '1 1 0 1 0 1 1 0 1',
};

/** One signal per row, one time step per column. */
type Timing = { rows: { name: string; values: (string | number)[]; key?: boolean }[]; notes: string[] };

function bitsOf(s: string): Bit[] {
  return s.replace(/[^01]/g, '').split('').slice(0, LIMITS.inputs).map((c) => (c === '1' ? 1 : 0));
}

function sequentialTiming(viz: LogicViz): Timing {
  const { mode, inputs, bits, direction, pulses } = viz.params;
  if (mode === 'sr-latch') {
    const pairs = inputs.trim().split(/\s+/).filter((p) => /^[01]{2}$/.test(p)).slice(0, LIMITS.inputs);
    let st: SrState = { q: 0, qBar: 1, invalid: false };
    const S: Bit[] = [];
    const R: Bit[] = [];
    const Q: string[] = [];
    const Qb: string[] = [];
    const notes: string[] = [];
    for (const p of pairs) {
      const s = (p[0] === '1' ? 1 : 0) as Bit;
      const r = (p[1] === '1' ? 1 : 0) as Bit;
      st = srLatchStep(st, s, r);
      S.push(s);
      R.push(r);
      Q.push(String(st.q));
      Qb.push(String(st.qBar));
      notes.push(s && r ? 'S = R = 1: both outputs forced to 0. Invalid for a latch.' : s ? 'Set: Q goes to 1.' : r ? 'Reset: Q goes to 0.' : st.invalid ? 'Hold after an invalid input: the real outcome is a race.' : 'Hold: Q keeps its value.');
    }
    return { rows: [{ name: 'S', values: S }, { name: 'R', values: R }, { name: 'Q', values: Q, key: true }, { name: "Q'", values: Qb }], notes };
  }
  if (mode === 'd-flip-flop') {
    // Each D value is held for one clock period: low half, then the rising edge.
    let st: DffState = { q: 0, clk: 0 };
    const clk: Bit[] = [];
    const D: Bit[] = [];
    const Q: Bit[] = [];
    const notes: string[] = [];
    for (const d of bitsOf(inputs)) {
      for (const c of [0, 1] as Bit[]) {
        const before = st.q;
        st = dFlipFlopStep(st, d, c);
        clk.push(c);
        D.push(d);
        Q.push(st.q);
        notes.push(c === 1 ? `Rising edge: Q takes D = ${d}${before === st.q ? ' (no change)' : ''}.` : `Clock low: Q holds ${st.q} whatever D does.`);
      }
    }
    return { rows: [{ name: 'CLK', values: clk }, { name: 'D', values: D }, { name: 'Q', values: Q, key: true }], notes };
  }
  if (mode === 'counter') {
    let count = 0;
    const cols: number[] = [0];
    for (let i = 0; i < pulses; i++) cols.push((count = counterStep(count, bits, direction)));
    const rows: Timing['rows'] = [];
    for (let j = bits - 1; j >= 0; j--) rows.push({ name: `Q${j}`, values: cols.map((v) => toBits(v, bits)[bits - 1 - j]!) });
    rows.push({ name: 'Value', values: cols, key: true });
    const mod = 1 << bits;
    return {
      rows,
      notes: cols.map((v, i) => (i === 0 ? 'Reset to 0.' : `Clock pulse ${i}: ${direction === 'up' ? 'add' : 'subtract'} 1 modulo ${mod}.${(direction === 'up' && v === 0) || (direction === 'down' && v === mod - 1) ? ' Wrapped around.' : ''}`)),
    };
  }
  const steps = runFsm(DETECT_101, bitsOf(inputs).map(String));
  return {
    rows: [
      { name: 'In', values: steps.map((s) => s.input) },
      { name: 'State', values: steps.map((s) => s.to) },
      { name: 'Out', values: steps.map((s) => s.output), key: true },
    ],
    notes: steps.map((s) => `${s.from} on ${s.input} goes to ${s.to}${s.output ? ': 101 seen.' : '.'}`),
  };
}

function TimingGrid({ timing, column }: { timing: Timing; column: number }) {
  const { colors } = useTheme();
  const cols = timing.rows[0]?.values.length ?? 0;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View>
        {timing.rows.map((r) => (
          <View key={r.name} style={styles.timingRow}>
            <Text variant="mono" tone="secondary" style={styles.timingName}>
              {r.name}
            </Text>
            {r.values.map((v, i) => {
              const current = i === column;
              const high = v === 1 || v === '1';
              return (
                <View
                  key={i}
                  style={[
                    styles.cell,
                    {
                      borderColor: current ? colors.primary : colors.hairline,
                      backgroundColor: i > column ? 'transparent' : high ? colors.raised : colors.surface,
                      opacity: i > column ? 0.35 : 1,
                    },
                  ]}
                >
                  <Text variant="mono" tabular tone={current && r.key ? 'accent' : high ? 'primary' : 'muted'} numberOfLines={1}>
                    {String(v)}
                  </Text>
                </View>
              );
            })}
          </View>
        ))}
        <View style={styles.timingRow}>
          <Text variant="mono" tone="muted" style={styles.timingName}>
            step
          </Text>
          {Array.from({ length: cols }, (_, i) => (
            <Text key={i} variant="caption" tone="muted" tabular style={[styles.cellLabel]}>
              {i}
            </Text>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

function TruthTableView({ expression }: { expression: string }) {
  const { colors } = useTheme();
  const p = parseLogic(expression);
  if (!p.ok) return null;
  const table = truthTable(expression);
  return (
    <View style={[styles.table, { borderColor: colors.hairline, backgroundColor: colors.surface }]} accessibilityLabel={`Truth table with ${table.rows.length} rows`}>
      <View style={[styles.tableRow, { borderBottomColor: colors.hairlineStrong }]}>
        {table.variables.map((v) => (
          <Text key={v} variant="mono" tone="secondary" style={styles.tableCell}>
            {v}
          </Text>
        ))}
        <Text variant="mono" tone="accent" style={[styles.tableCell, styles.outCell, { borderLeftColor: colors.hairlineStrong }]}>
          out
        </Text>
      </View>
      {table.rows.map((r, i) => (
        <View key={i} style={[styles.tableRow, { borderBottomColor: colors.hairline, backgroundColor: r.output ? colors.accentSoft : 'transparent' }]}>
          {r.inputs.map((b, j) => (
            <Text key={j} variant="mono" tabular tone={b ? 'primary' : 'muted'} style={styles.tableCell}>
              {b}
            </Text>
          ))}
          <Text variant="mono" tabular tone={r.output ? 'accent' : 'muted'} style={[styles.tableCell, styles.outCell, { borderLeftColor: colors.hairlineStrong }]}>
            {r.output}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function LogicExperiment({ viz, onChange, aside, compact }: ExperimentProps<LogicViz>) {
  const { mode } = viz.params;
  const [draft, setDraft] = useState(viz.params.expression);
  const parsed = parseLogic(draft);
  const timing = useMemo(() => (mode === 'truth-table' ? null : sequentialTiming(viz)), [viz, mode]);
  const columns = timing?.rows[0]?.values.length ?? 0;
  const player = useStepPlayer(Math.max(1, columns), 600);
  const setParams = (p: Partial<LogicViz['params']>) => onChange({ ...viz, params: { ...viz.params, ...p } });

  const sop = useMemo(() => (mode === 'truth-table' && parseLogic(viz.params.expression).ok ? sumOfProducts(truthTable(viz.params.expression)) : null), [mode, viz.params.expression]);

  const canvas =
    mode === 'truth-table' ? (
      <View style={{ gap: space[3] }}>
        <Text variant="title">{viz.params.expression}</Text>
        <TruthTableView expression={viz.params.expression} />
      </View>
    ) : (
      <View style={{ gap: space[4] }}>
        <Text variant="title">{MODE_TITLES[mode]}</Text>
        {timing && columns > 0 ? (
          <>
            <TimingGrid timing={timing} column={compact ? columns - 1 : player.index} />
            {!compact ? (
              <>
                <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
                  {timing.notes[player.index]}
                </Text>
                <PlayerControls player={player} position={`Step ${player.index} of ${columns - 1}`} progress={columns > 1 ? player.index / (columns - 1) : 1} />
              </>
            ) : null}
          </>
        ) : (
          <Text variant="body" tone="secondary">
            Enter an input sequence to step through.
          </Text>
        )}
      </View>
    );

  const panel = (
    <>
      <PanelSection title="Circuit">
        <SegmentedControl
          accessibilityLabel="Circuit"
          value={mode}
          onChange={(m) => {
            player.reset();
            setParams({ mode: m, inputs: viz.params.mode === m ? viz.params.inputs : DEFAULT_INPUTS[m], expression: m === 'truth-table' && !viz.params.expression ? 'A AND B' : viz.params.expression });
            if (m === 'truth-table' && !viz.params.expression) setDraft('A AND B');
          }}
          options={MODES}
        />
      </PanelSection>
      {mode === 'truth-table' ? (
        <PanelSection title="Expression">
          <TextField
            label="Output ="
            value={draft}
            autoCapitalize="characters"
            autoCorrect={false}
            error={parsed.ok ? null : parsed.error.message}
            helper="AND OR NOT XOR NAND NOR, or & | ! ^ and ' for NOT. Up to six inputs."
            onChangeText={(s) => {
              setDraft(s);
              if (parseLogic(s).ok) setParams({ expression: s });
            }}
          />
          {sop ? <Readout rows={[{ label: 'Sum of products', value: sop, key: true }]} /> : null}
        </PanelSection>
      ) : mode === 'counter' ? (
        <PanelSection title="Counter">
          <SegmentedControl
            accessibilityLabel="Bits"
            value={viz.params.bits}
            onChange={(bits) => setParams({ bits })}
            options={[2, 3, 4, 5].map((b) => ({ value: b, label: `${b} bits` }))}
          />
          <SegmentedControl
            accessibilityLabel="Direction"
            value={viz.params.direction}
            onChange={(direction) => setParams({ direction })}
            options={[
              { value: 'up', label: 'Count up' },
              { value: 'down', label: 'Count down' },
            ]}
          />
          <SegmentedControl
            accessibilityLabel="Clock pulses"
            value={viz.params.pulses}
            onChange={(pulses) => setParams({ pulses })}
            options={[8, 12, 16, 20].map((n) => ({ value: n, label: `${n} pulses` }))}
          />
        </PanelSection>
      ) : (
        <PanelSection title="Inputs">
          <TextField
            label={mode === 'sr-latch' ? 'SR pairs' : mode === 'd-flip-flop' ? 'D per clock cycle' : 'Input bits'}
            value={viz.params.inputs}
            autoCorrect={false}
            keyboardType="numbers-and-punctuation"
            helper={mode === 'sr-latch' ? 'Pairs SR separated by spaces, e.g. 10 00 01 11' : 'Zeros and ones; spaces are ignored'}
            onChangeText={(inputs) => {
              player.reset();
              setParams({ inputs: inputs.replace(/[^01\s]/g, '').slice(0, LIMITS.inputs * 3) });
            }}
          />
        </PanelSection>
      )}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

const styles = StyleSheet.create({
  timingRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginBottom: 3 },
  timingName: { width: 52 },
  cell: { width: 34, height: 30, borderRadius: radius.xs, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  cellLabel: { width: 34, textAlign: 'center' },
  table: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, overflow: 'hidden', alignSelf: 'flex-start' },
  tableRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  tableCell: { width: 44, paddingVertical: 6, textAlign: 'center', fontSize: 13 },
  outCell: { borderLeftWidth: StyleSheet.hairlineWidth, width: 56 },
});
