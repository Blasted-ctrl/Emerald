import { Plus, Trash2, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Button, IconButton, SegmentedControl, Text, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, radius, space } from '@/theme/tokens';

import { bits, MAX_CACHE_ACCESSES, parseAddresses, simulateCache, type MissKind } from '../engines/cache';
import { describeHeapOperation, POLICY_LABELS, simulateHeap } from '../engines/heap';
import { simulatePaging } from '../engines/paging';
import { cellAt, formatProgram, parseProgram, simulatePipeline, type PipelineCell } from '../engines/pipeline';
import { formatNumber } from '../engines/plot';
import {
  BLOCK_SIZES,
  LIMITS,
  PAGE_SIZES,
  type CachePolicy,
  type CacheViz,
  type FitPolicy,
  type HeapOperation,
  type HeapViz,
  type PagePolicy,
  type PagingViz,
  type PipelineViz,
} from '../schema';
import { ExperimentFrame, PanelSection, Readout } from '../ui/Panel';
import { PlayerControls, useStepPlayer } from '../ui/Player';
import { HIDDEN_TEXT, type ExperimentProps } from './shared';

const hex = (n: number) => `0x${n.toString(16).toUpperCase()}`;
const pct = (num: number, den: number) => (den ? `${Math.round((100 * num) / den)} %` : '-');

/** A text editor that keeps its draft locally and commits only text that parses. */
function CommitField<T>({
  label,
  initial,
  parse,
  onCommit,
  helper,
  multiline,
}: {
  label: string;
  initial: string;
  parse: (s: string) => { ok: true; value: T } | { ok: false; error: string };
  onCommit: (v: T) => void;
  helper?: string;
  multiline?: boolean;
}) {
  const [draft, setDraft] = useState(initial);
  const parsed = parse(draft);
  return (
    <TextField
      label={label}
      value={draft}
      multiline={multiline}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      helper={helper}
      error={parsed.ok ? null : parsed.error}
      style={{ fontFamily: fontFamily.mono, fontSize: 14, ...(multiline ? { minHeight: 150, textAlignVertical: 'top' as const } : {}) }}
      onChangeText={(s) => {
        setDraft(s);
        const r = parse(s);
        if (r.ok) onCommit(r.value);
      }}
    />
  );
}

/** One square per access: the key on top, the outcome underneath once it has happened. */
function AccessStrip({ items, current, accessibilityLabel }: { items: { key: string; sub: string; bad?: boolean }[]; current: number; accessibilityLabel: string }) {
  const { colors } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} accessibilityLabel={accessibilityLabel}>
      {items.map((it, i) => {
        const done = it.sub !== '';
        const isCurrent = i === current;
        return (
          <View
            key={i}
            style={[
              styles.access,
              { borderColor: isCurrent ? colors.primary : colors.hairline, backgroundColor: done ? colors.raised : 'transparent', opacity: done || isCurrent ? 1 : 0.55 },
            ]}
          >
            <Text variant="mono" tone={isCurrent ? 'accent' : 'primary'} numberOfLines={1}>
              {it.key}
            </Text>
            <Text variant="caption" tone={it.bad ? 'warning' : done ? 'primary' : 'muted'} numberOfLines={1}>
              {done ? it.sub : ' '}
            </Text>
          </View>
        );
      })}
    </ScrollView>
  );
}

// ---- CPU pipeline -----------------------------------------------------------------------------

const LABEL_W = 156;
const CYCLE_W = 42;

function StageCell({ cell, current }: { cell: PipelineCell | null; current: boolean }) {
  const { colors } = useTheme();
  const border = !cell ? 'transparent' : cell.kind === 'stall' ? colors.warning : current ? colors.primary : colors.hairline;
  return (
    <View
      style={[
        styles.cycleCell,
        {
          borderColor: border,
          borderStyle: cell?.kind === 'stall' ? 'dashed' : 'solid',
          backgroundColor: !cell ? 'transparent' : cell.kind === 'normal' ? (current ? colors.accentSoft : colors.raised) : 'transparent',
        },
      ]}
    >
      {cell ? (
        <Text
          variant="mono"
          tone={cell.kind === 'stall' ? 'warning' : cell.kind === 'flushed' ? 'muted' : current ? 'accent' : 'primary'}
          style={[{ fontSize: 11 }, cell.kind === 'flushed' && { textDecorationLine: 'line-through' }]}
        >
          {cell.stage}
        </Text>
      ) : null}
    </View>
  );
}

export function PipelineExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<PipelineViz>) {
  const { colors } = useTheme();
  const { instructions, forwarding } = viz.params;
  const timing = useMemo(() => simulatePipeline(instructions, forwarding), [instructions, forwarding]);
  // Frame 0 is before the first cycle; frame c shows the pipeline up to the end of cycle c.
  const player = useStepPlayer(timing.cycles + 1, 600);
  const k = hidden ? 0 : compact ? timing.cycles : player.index;
  const columns = Array.from({ length: timing.cycles }, (_, i) => i + 1);

  const busy = k > 0 ? timing.rows.map((r) => ({ r, c: cellAt(r, k) })).filter((x): x is { r: (typeof timing.rows)[number]; c: PipelineCell } => x.c != null) : [];
  const stalled = busy.filter((x) => x.c.kind === 'stall' && x.c.stage === 'ID');
  const note = hidden
    ? HIDDEN_TEXT
    : k === 0
      ? `${instructions.length} instructions, forwarding ${forwarding ? 'on' : 'off'}. Step through the cycles.`
      : `Cycle ${k}: ${busy.map((x) => `${x.c.stage} ${x.r.index == null ? '(flushed)' : x.r.label.split(' ')[0]}`).join(', ') || 'pipeline empty'}.${
          stalled.length ? ` ${stalled[0]!.r.label} stalls: it ${stalled[0]!.r.reason}.` : ''
        }`;

  const canvas = (
    <View style={{ gap: space[4] }}>
      <View style={[styles.stage, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
        {hidden ? (
          <View style={{ gap: space[1] }}>
            {instructions.map((ins, i) => (
              <Text key={i} variant="mono" tone="secondary">
                {`${i + 1}  ${formatProgram([ins])}`}
              </Text>
            ))}
          </View>
        ) : (
          <View style={{ flexDirection: 'row' }}>
            <View style={{ width: LABEL_W }}>
              <View style={styles.cycleHead} />
              {timing.rows.map((r, i) => (
                <View key={i} style={styles.rowLabel}>
                  <Text variant="mono" tone={r.index == null ? 'muted' : 'primary'} numberOfLines={1} style={{ fontSize: 12 }}>
                    {r.index == null ? '  flushed' : r.label}
                  </Text>
                </View>
              ))}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View accessible accessibilityLabel={`Pipeline diagram, ${timing.cycles} cycles, shown up to cycle ${k}`}>
                <View style={{ flexDirection: 'row' }}>
                  {columns.map((c) => (
                    <View key={c} style={[styles.cycleHead, { width: CYCLE_W }]}>
                      <Text variant="mono" tabular tone={c === k ? 'accent' : 'muted'} style={{ fontSize: 11 }}>
                        {c}
                      </Text>
                    </View>
                  ))}
                </View>
                {timing.rows.map((r, i) => (
                  <View key={i} style={{ flexDirection: 'row' }}>
                    {columns.map((c) => (
                      <View key={c} style={{ width: CYCLE_W, backgroundColor: c === k ? colors.accentSoft : 'transparent' }}>
                        <StageCell cell={c <= k ? cellAt(r, c) : null} current={c === k} />
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
        )}
      </View>
      {!hidden ? (
        <View style={styles.legend}>
          <Text variant="caption" tone="muted">
            Dashed: stalled (bubble). Struck through: fetched on the wrong path and flushed.
          </Text>
        </View>
      ) : null}
      {!compact ? (
        <>
          <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
            {note}
          </Text>
          <PlayerControls player={player} position={`Cycle ${k} of ${timing.cycles}`} progress={timing.cycles ? k / timing.cycles : 1} disabled={hidden} />
        </>
      ) : null}
    </View>
  );

  const set = (next: Partial<PipelineViz['params']>) => {
    player.reset();
    onChange({ ...viz, params: { ...viz.params, ...next } });
  };

  const panel = (
    <>
      <PanelSection title="Forwarding">
        <SegmentedControl
          accessibilityLabel="Forwarding"
          value={forwarding ? 'on' : 'off'}
          onChange={(v) => set({ forwarding: v === 'on' })}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'on', label: 'On' },
          ]}
        />
      </PanelSection>
      <PanelSection title="Program" detail={`${instructions.length} of ${LIMITS.instructions}`}>
        <CommitField
          label="One instruction per line"
          initial={formatProgram(instructions)}
          multiline
          helper="add/sub/and/or rd, rs, rt · lw rd, 0(rs) · sw rt, 0(rs) · beq rs, rt, taken|not · nop"
          parse={(s) => {
            const r = parseProgram(s);
            return r.ok ? { ok: true, value: r.instructions } : { ok: false, error: r.error };
          }}
          onCommit={(instructions) => set({ instructions })}
        />
      </PanelSection>
      {!hidden ? (
        <PanelSection title="Timing">
          <Readout
            rows={[
              { label: 'Total cycles', value: String(timing.cycles), key: true },
              { label: 'With no hazards (n + 4)', value: String(timing.ideal) },
              { label: 'Data stall cycles', value: String(timing.stalls) },
              { label: 'Taken-branch penalty', value: `${timing.branchPenalty} cycles, ${timing.flushed} flushed` },
              { label: 'CPI, steady state', value: formatNumber(timing.cpi, 3) },
            ]}
          />
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- Cache --------------------------------------------------------------------------------

const MISS_SHORT: Record<MissKind, string> = { compulsory: 'cold', capacity: 'cap', conflict: 'conf' };
const ADDRESS_BITS = 16;

export function CacheExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<CacheViz>) {
  const { colors } = useTheme();
  const p = viz.params;
  const trace = useMemo(() => simulateCache(p, p.addresses), [p]);
  const player = useStepPlayer(p.addresses.length + 1, 700);
  const k = hidden ? 0 : compact ? p.addresses.length : player.index;
  const event = k > 0 ? trace.events[k - 1]! : null;
  const sofar = trace.events.slice(0, k);
  const tagBits = ADDRESS_BITS - trace.indexBits - trace.offsetBits;
  // The address being explained: the current access, or the first one before playing.
  const shown = event ?? (p.addresses.length ? { ...trace.events[0]!, hit: false } : null);

  const set = (next: Partial<CacheViz['params']>) => {
    player.reset();
    const merged = { ...p, ...next };
    if (merged.ways > merged.lines) merged.ways = merged.lines;
    onChange({ ...viz, params: merged });
  };

  const canvas = (
    <View style={{ gap: space[4] }}>
      <View style={[styles.stage, { borderColor: colors.hairline, backgroundColor: colors.surface, gap: space[3] }]}>
        {shown ? (
          <View style={{ gap: space[1] }} accessible accessibilityLabel={`Address ${shown.address}: tag ${shown.tag}, set ${shown.index}, offset ${shown.offset}`}>
            <Text variant="label" tone="secondary">
              {`Address ${shown.address} (${hex(shown.address)})`}
            </Text>
            <View style={styles.bitsRow}>
              {[
                { name: 'tag', value: shown.tag, width: tagBits, tone: 'primary' as const },
                { name: 'set', value: shown.index, width: trace.indexBits, tone: 'accent' as const },
                { name: 'offset', value: shown.offset, width: trace.offsetBits, tone: 'secondary' as const },
              ]
                .filter((f) => f.width > 0)
                .map((f) => (
                  <View key={f.name} style={[styles.bitField, { borderColor: colors.hairlineStrong }]}>
                    <Text variant="mono" tone={f.tone} style={{ fontSize: 13 }}>
                      {bits(f.value, f.width)}
                    </Text>
                    <Text variant="caption" tone="muted">{`${f.name} ${f.value}`}</Text>
                  </View>
                ))}
            </View>
          </View>
        ) : (
          <Text variant="body" tone="muted">
            No addresses yet
          </Text>
        )}
        <Text variant="label" tone="secondary">
          Accesses
        </Text>
        <AccessStrip
          accessibilityLabel="Access sequence"
          current={k - 1}
          items={p.addresses.map((a, i) => {
            const e = i < k ? trace.events[i]! : null;
            return { key: String(a), sub: e ? (e.hit ? 'hit' : MISS_SHORT[e.miss!]) : '', bad: e ? !e.hit : false };
          })}
        />
        <Text variant="label" tone="secondary" style={{ marginTop: space[2] }}>
          {`${trace.sets} set${trace.sets === 1 ? '' : 's'} × ${p.ways} way${p.ways === 1 ? '' : 's'}`}
        </Text>
        <View style={{ gap: space[1] }}>
          {Array.from({ length: trace.sets }, (_, s) => (
            <View key={s} style={styles.setRow}>
              <Text variant="mono" tone={event?.index === s ? 'accent' : 'muted'} tabular style={styles.setLabel}>
                {`set ${s}`}
              </Text>
              {Array.from({ length: p.ways }, (_, w) => {
                const line = event?.sets[s]![w];
                const fresh = event != null && event.index === s && event.way === w;
                return (
                  <View
                    key={w}
                    style={[styles.line, { borderColor: fresh ? colors.primary : colors.hairlineStrong, backgroundColor: fresh ? colors.accentSoft : colors.surface }]}
                    accessibilityLabel={line?.valid ? `Set ${s} way ${w}: tag ${line.tag}, block ${line.block}` : `Set ${s} way ${w}: empty`}
                  >
                    <Text variant="mono" tone={line?.valid ? (fresh ? 'accent' : 'primary') : 'muted'} numberOfLines={1}>
                      {line?.valid ? `tag ${line.tag}` : '-'}
                    </Text>
                    {line?.valid ? (
                      <Text variant="caption" tone="muted" numberOfLines={1}>
                        {`block ${line.block}`}
                      </Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </View>
      {!compact ? (
        <>
          <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
            {hidden
              ? HIDDEN_TEXT
              : event
                ? event.hit
                  ? `Block ${event.block} is in set ${event.index} with tag ${event.tag}: a hit.`
                  : `Block ${event.block} is not in set ${event.index}: a ${event.miss} miss. Load it into way ${event.way}${event.evicted != null ? `, evicting block ${event.evicted}` : ''}.${
                      event.miss === 'conflict' ? ' A fully associative cache of the same size would have hit.' : event.miss === 'capacity' ? ' Even a fully associative cache this size would miss.' : ''
                    }`
                : `Empty cache: ${p.lines} lines of ${p.blockSize} bytes.`}
          </Text>
          <PlayerControls player={player} position={`Access ${k} of ${p.addresses.length}`} progress={p.addresses.length ? k / p.addresses.length : 1} disabled={hidden} />
        </>
      ) : null}
    </View>
  );

  const wayOptions = [1, 2, 4, 8, 16].filter((w) => w <= p.lines);
  const panel = (
    <>
      <PanelSection title="Lines">
        <SegmentedControl accessibilityLabel="Cache lines" value={p.lines} onChange={(lines) => set({ lines })} options={[1, 2, 4, 8, 16].map((n) => ({ value: n, label: String(n) }))} />
      </PanelSection>
      <PanelSection title="Block size" detail="bytes">
        <SegmentedControl accessibilityLabel="Block size in bytes" value={p.blockSize} onChange={(blockSize) => set({ blockSize })} options={BLOCK_SIZES.map((n) => ({ value: n, label: String(n) }))} />
      </PanelSection>
      <PanelSection title="Associativity">
        <SegmentedControl
          accessibilityLabel="Ways per set"
          value={p.ways}
          onChange={(ways) => set({ ways })}
          options={wayOptions.map((w) => ({ value: w, label: w === 1 ? 'Direct' : w === p.lines ? 'Full' : `${w}-way` }))}
        />
      </PanelSection>
      <PanelSection title="Replacement">
        <SegmentedControl<CachePolicy>
          accessibilityLabel="Replacement policy"
          value={p.policy}
          onChange={(policy) => set({ policy })}
          options={[
            { value: 'lru', label: 'LRU' },
            { value: 'fifo', label: 'FIFO' },
          ]}
        />
      </PanelSection>
      <PanelSection title="Addresses" detail={`${p.addresses.length} of ${MAX_CACHE_ACCESSES}`}>
        <CommitField
          label="Byte addresses, decimal or 0x hex"
          initial={p.addresses.join(' ')}
          parse={(s) => {
            const r = parseAddresses(s, LIMITS.addresses, LIMITS.address);
            return r.ok ? { ok: true, value: r.addresses } : r;
          }}
          onCommit={(addresses) => set({ addresses })}
        />
      </PanelSection>
      {!hidden ? (
        <PanelSection title="Counts so far">
          <Readout
            rows={[
              { label: 'Hits', value: `${sofar.filter((e) => e.hit).length} / ${trace.hits}`, key: true },
              { label: 'Compulsory misses', value: `${sofar.filter((e) => e.miss === 'compulsory').length} / ${trace.compulsory}` },
              { label: 'Conflict misses', value: `${sofar.filter((e) => e.miss === 'conflict').length} / ${trace.conflict}` },
              { label: 'Capacity misses', value: `${sofar.filter((e) => e.miss === 'capacity').length} / ${trace.capacity}` },
              { label: 'Hit rate', value: pct(trace.hits, p.addresses.length) },
              { label: 'Address split', value: `${tagBits} | ${trace.indexBits} | ${trace.offsetBits} bits` },
            ]}
          />
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- Paging ---------------------------------------------------------------------------------

const PAGE_SIZE_LABELS: Record<number, string> = { 256: '256', 512: '512', 1024: '1K', 2048: '2K', 4096: '4K' };

export function PagingExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<PagingViz>) {
  const { colors } = useTheme();
  const p = viz.params;
  const trace = useMemo(() => simulatePaging(p, p.addresses), [p]);
  const player = useStepPlayer(p.addresses.length + 1, 700);
  const k = hidden ? 0 : compact ? p.addresses.length : player.index;
  const event = k > 0 ? trace.events[k - 1]! : null;
  const faultsSoFar = trace.events.slice(0, k).filter((e) => e.fault).length;
  const vpns = p.addresses.map((a) => Math.floor(a / p.pageSize));

  const set = (next: Partial<PagingViz['params']>) => {
    player.reset();
    onChange({ ...viz, params: { ...p, ...next } });
  };

  const canvas = (
    <View style={{ gap: space[4] }}>
      <View style={[styles.stage, { borderColor: colors.hairline, backgroundColor: colors.surface, gap: space[3] }]}>
        <Text variant="label" tone="secondary">
          Translation
        </Text>
        {event ? (
          <View style={styles.translate} accessible accessibilityLabel={`Virtual ${event.address} is page ${event.vpn} offset ${event.offset}, frame ${event.frame}, physical ${event.physical}`}>
            <Text variant="mono">{`VA ${event.address}`}</Text>
            <Text variant="mono" tone="muted">→</Text>
            <Text variant="mono">{`page ${event.vpn} + ${event.offset}`}</Text>
            <Text variant="mono" tone="muted">→</Text>
            <Text variant="mono" tone={event.fault ? 'warning' : 'accent'}>{`frame ${event.frame}${event.fault ? ' (fault)' : ''}`}</Text>
            <Text variant="mono" tone="muted">→</Text>
            <Text variant="mono" tone="accent">{`PA ${event.frame} × ${p.pageSize} + ${event.offset} = ${event.physical}`}</Text>
          </View>
        ) : (
          <Text variant="body" tone="muted">
            {p.addresses.length ? `VA ${p.addresses[0]} is page ${vpns[0]}, offset ${p.addresses[0]! % p.pageSize}.` : 'No addresses yet'}
          </Text>
        )}
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View accessible accessibilityLabel={`Frames over time, ${hidden ? 'hidden' : `${faultsSoFar} faults so far`}`}>
            <View style={styles.pagingRow}>
              <Text variant="caption" tone="muted" style={styles.pagingLabel}>
                page
              </Text>
              {vpns.map((v, i) => (
                <View key={i} style={[styles.pagingCell, { borderColor: i === k - 1 ? colors.primary : 'transparent' }]}>
                  <Text variant="mono" tone={i === k - 1 ? 'accent' : 'primary'}>
                    {v}
                  </Text>
                </View>
              ))}
            </View>
            {Array.from({ length: p.frames }, (_, f) => (
              <View key={f} style={styles.pagingRow}>
                <Text variant="caption" tone="muted" style={styles.pagingLabel}>
                  {`frame ${f}`}
                </Text>
                {vpns.map((_, i) => {
                  const e = i < k ? trace.events[i]! : null;
                  const value = e?.frames[f];
                  const loaded = e?.fault && e.frame === f;
                  return (
                    <View
                      key={i}
                      style={[styles.pagingCell, { borderColor: colors.hairline, backgroundColor: loaded ? colors.accentSoft : e ? colors.raised : 'transparent' }]}
                    >
                      <Text variant="mono" tone={loaded ? 'accent' : 'secondary'}>
                        {value == null ? '' : String(value)}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ))}
            <View style={styles.pagingRow}>
              <Text variant="caption" tone="muted" style={styles.pagingLabel}>
                fault
              </Text>
              {vpns.map((_, i) => (
                <View key={i} style={styles.pagingCell}>
                  <Text variant="mono" tone="warning">
                    {i < k && trace.events[i]!.fault ? 'F' : ''}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </ScrollView>
        {event ? (
          <Text variant="caption" tone="muted">
            {`Page table: ${event.pageTable.map((e) => `${e.vpn}→${e.frame}`).join('  ') || 'empty'}`}
          </Text>
        ) : null}
      </View>
      {!compact ? (
        <>
          <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
            {hidden
              ? HIDDEN_TEXT
              : event
                ? event.fault
                  ? `Page ${event.vpn} is not resident: a page fault. Load it into frame ${event.frame}${event.evicted != null ? `, evicting page ${event.evicted}` : ''}.`
                  : `Page ${event.vpn} is in frame ${event.frame}: no fault.`
                : `${p.frames} empty frames of ${p.pageSize} bytes.`}
          </Text>
          <PlayerControls player={player} position={`Reference ${k} of ${p.addresses.length}`} progress={p.addresses.length ? k / p.addresses.length : 1} disabled={hidden} />
        </>
      ) : null}
    </View>
  );

  const panel = (
    <>
      <PanelSection title="Frames">
        <SegmentedControl accessibilityLabel="Physical frames" value={p.frames} onChange={(frames) => set({ frames })} options={[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: String(n) }))} />
      </PanelSection>
      <PanelSection title="Page size" detail="bytes">
        <SegmentedControl accessibilityLabel="Page size in bytes" value={p.pageSize} onChange={(pageSize) => set({ pageSize })} options={PAGE_SIZES.map((n) => ({ value: n, label: PAGE_SIZE_LABELS[n] ?? String(n) }))} />
      </PanelSection>
      <PanelSection title="Replacement">
        <SegmentedControl<PagePolicy>
          accessibilityLabel="Page replacement policy"
          value={p.policy}
          onChange={(policy) => set({ policy })}
          options={[
            { value: 'fifo', label: 'FIFO' },
            { value: 'lru', label: 'LRU' },
            { value: 'opt', label: 'Optimal' },
          ]}
        />
      </PanelSection>
      <PanelSection title="Virtual addresses" detail={`${p.addresses.length} of ${LIMITS.addresses}`}>
        <CommitField
          label="Decimal or 0x hex"
          initial={p.addresses.join(' ')}
          parse={(s) => {
            const r = parseAddresses(s, LIMITS.addresses, LIMITS.address);
            return r.ok ? { ok: true, value: r.addresses } : r;
          }}
          onCommit={(addresses) => set({ addresses })}
        />
      </PanelSection>
      {!hidden ? (
        <PanelSection title="Counts so far">
          <Readout
            rows={[
              { label: 'Page faults', value: `${faultsSoFar} / ${trace.faults}`, key: true },
              { label: 'Evictions', value: String(trace.evictions) },
              { label: 'Fault rate', value: pct(trace.faults, p.addresses.length) },
              { label: 'Distinct pages', value: String(new Set(vpns).size) },
            ]}
          />
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- Heap -------------------------------------------------------------------------------------

const HEAP_SIZES = [32, 64, 128, 256, 512, 1024];

export function HeapExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<HeapViz>) {
  const { colors } = useTheme();
  const { size, policy, operations } = viz.params;
  const trace = useMemo(() => simulateHeap(size, policy, operations), [size, policy, operations]);
  const player = useStepPlayer(trace.steps.length, 750);
  const k = hidden ? 0 : compact ? trace.steps.length - 1 : player.index;
  const step = trace.steps[k]!;
  const failedSoFar = trace.steps.slice(1, k + 1).filter((s) => s.kind === 'failed').length;
  const [kind, setKind] = useState<'alloc' | 'free'>('alloc');
  const [name, setName] = useState('G');
  const [bytes, setBytes] = useState('8');
  const n = Number(bytes);
  const nameOk = /^[A-Za-z][A-Za-z0-9]*$/.test(name) && name.length <= LIMITS.heapName;
  const sizeOk = kind === 'free' || (Number.isInteger(n) && n >= 1 && n <= LIMITS.heapSize);

  const set = (next: Partial<HeapViz['params']>) => {
    player.reset();
    onChange({ ...viz, params: { ...viz.params, ...next } });
  };
  const sizes = HEAP_SIZES.includes(size) ? HEAP_SIZES : [...HEAP_SIZES, size].sort((a, b) => a - b);

  const canvas = (
    <View style={{ gap: space[4] }}>
      <View style={[styles.stage, { borderColor: colors.hairline, backgroundColor: colors.surface, gap: space[2] }]}>
        <View
          style={[styles.heapBar, { borderColor: colors.hairlineStrong }]}
          accessible
          accessibilityLabel={`Heap of ${size} bytes: ${step.blocks.map((b) => `${b.name ?? 'free'} ${b.size} at ${b.start}`).join(', ')}`}
        >
          {step.blocks.map((b, i) => {
            const fresh = step.at === b.start && b.name != null && step.kind === 'alloc';
            return (
              <View
                key={`${b.start}-${i}`}
                style={[
                  styles.heapBlock,
                  {
                    flex: b.size,
                    borderLeftWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
                    borderColor: colors.hairlineStrong,
                    backgroundColor: b.name == null ? 'transparent' : fresh ? colors.primary : colors.accentSoft,
                  },
                ]}
              >
                <Text variant="mono" tone={b.name == null ? 'muted' : fresh ? 'onPrimary' : 'primary'} numberOfLines={1} style={{ fontSize: 11 }}>
                  {b.name ?? (b.size / size >= 0.08 ? 'free' : '')}
                </Text>
                {b.size / size >= 0.08 ? (
                  <Text variant="caption" tone={fresh ? 'onPrimary' : 'muted'} numberOfLines={1} style={{ fontSize: 10 }}>
                    {b.size}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
        <View style={styles.heapScale}>
          <Text variant="mono" tone="muted" style={{ fontSize: 11 }}>
            0
          </Text>
          <Text variant="mono" tone="muted" style={{ fontSize: 11 }}>
            {size}
          </Text>
        </View>
        <View style={styles.chips}>
          {step.blocks.map((b, i) => (
            <Text key={i} variant="mono" tone={b.name == null ? 'muted' : 'secondary'} style={{ fontSize: 12 }}>
              {`${b.name ?? 'hole'} [${b.start}, ${b.start + b.size})`}
            </Text>
          ))}
        </View>
      </View>
      {!compact ? (
        <>
          <Text variant="body" tone={step.kind === 'failed' || step.kind === 'error' ? 'warning' : 'secondary'} accessibilityLiveRegion="polite">
            {hidden ? HIDDEN_TEXT : `${step.opIndex >= 0 ? `${describeHeapOperation(operations[step.opIndex]!)}: ` : ''}${step.note}`}
          </Text>
          <PlayerControls player={player} position={`Step ${k} of ${trace.steps.length - 1}`} progress={trace.steps.length > 1 ? k / (trace.steps.length - 1) : 1} disabled={hidden} />
        </>
      ) : null}
    </View>
  );

  const panel = (
    <>
      <PanelSection title="Placement">
        <SegmentedControl<FitPolicy>
          accessibilityLabel="Placement policy"
          value={policy}
          onChange={(p) => set({ policy: p })}
          options={(['first', 'next', 'best', 'worst'] as const).map((p) => ({ value: p, label: POLICY_LABELS[p].replace(' fit', '') }))}
        />
      </PanelSection>
      <PanelSection title="Heap size" detail="bytes">
        <SegmentedControl accessibilityLabel="Heap size in bytes" value={size} onChange={(s) => set({ size: s })} options={sizes.map((s) => ({ value: s, label: String(s) }))} />
      </PanelSection>
      <PanelSection title="Add an operation" detail={`${operations.length} of ${LIMITS.heapOperations}`}>
        <SegmentedControl
          accessibilityLabel="Operation"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'alloc', label: 'Alloc' },
            { value: 'free', label: 'Free' },
          ]}
        />
        <View style={styles.addRow}>
          <TextField label="Name" value={name} onChangeText={setName} autoCapitalize="characters" autoCorrect={false} containerStyle={{ flex: 1 }} error={nameOk ? null : 'Up to 4 letters or digits'} />
          {kind === 'alloc' ? (
            <TextField label="Bytes" value={bytes} onChangeText={setBytes} keyboardType="number-pad" containerStyle={{ flex: 1 }} error={sizeOk ? null : `1 to ${LIMITS.heapSize}`} />
          ) : null}
          <Button
            label="Add"
            icon={Plus}
            variant="primary"
            disabled={!nameOk || !sizeOk || operations.length >= LIMITS.heapOperations}
            onPress={() => {
              const op: HeapOperation = kind === 'alloc' ? { op: 'alloc', name, size: n } : { op: 'free', name };
              set({ operations: [...operations, op] });
            }}
          />
        </View>
      </PanelSection>
      <PanelSection title="Operations">
        <View style={styles.chips}>
          {operations.map((o, i) => {
            const current = step.opIndex === i;
            return (
              <View key={i} style={[styles.chip, { borderColor: current ? colors.primary : colors.hairline, backgroundColor: colors.raised }]}>
                <Text variant="mono" tone={current ? 'accent' : 'primary'}>
                  {describeHeapOperation(o)}
                </Text>
                <IconButton icon={X} label={`Remove ${describeHeapOperation(o)}`} size={28} onPress={() => set({ operations: operations.filter((_, j) => j !== i) })} />
              </View>
            );
          })}
        </View>
        <Button label="Clear all" icon={Trash2} size="sm" variant="ghost" disabled={!operations.length} onPress={() => set({ operations: [] })} />
      </PanelSection>
      {!hidden ? (
        <PanelSection title="After this step">
          <Readout
            rows={[
              { label: 'Failed requests', value: `${failedSoFar} / ${trace.failed}`, key: true },
              { label: 'Free bytes', value: String(step.stats.free) },
              { label: 'Largest hole', value: String(step.stats.largest) },
              { label: 'Holes', value: String(step.stats.holes) },
              { label: 'External fragmentation', value: `${Math.round(step.stats.fragmentation * 100)} %` },
            ]}
          />
          <Text variant="caption" tone="muted">
            Fragmentation is 1 − largest hole / free bytes: 0 when all free space is one hole.
          </Text>
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

const styles = StyleSheet.create({
  stage: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[5] },
  strip: { gap: space[1] },
  access: { minWidth: 44, height: 52, paddingHorizontal: space[1], borderRadius: radius.sm, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  cycleHead: { height: 24, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { height: 34, justifyContent: 'center', paddingRight: space[2] },
  cycleCell: { height: 30, marginVertical: 2, marginHorizontal: 2, borderRadius: radius.xs, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  bitsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  bitField: { borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: space[2], paddingVertical: space[1], alignItems: 'center', gap: 2 },
  setRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  setLabel: { width: 52 },
  line: { minWidth: 72, height: 44, paddingHorizontal: space[2], borderRadius: radius.sm, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  translate: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  pagingRow: { flexDirection: 'row', alignItems: 'center' },
  pagingLabel: { width: 56 },
  pagingCell: { width: 36, height: 30, marginHorizontal: 1, marginVertical: 1, borderRadius: radius.xs, borderWidth: 1, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  heapBar: { flexDirection: 'row', height: 64, borderWidth: 1, borderRadius: radius.sm, overflow: 'hidden' },
  heapBlock: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', minWidth: 1 },
  heapScale: { flexDirection: 'row', justifyContent: 'space-between' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space[1], paddingLeft: space[3], borderRadius: radius.md, borderWidth: 1 },
  addRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space[2] },
});
