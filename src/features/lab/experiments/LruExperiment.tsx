import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { SegmentedControl, Text, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { MAX_LRU_ACCESSES, simulateLru } from '../engines/lru';
import { LIMITS, type LruViz } from '../schema';
import { ExperimentFrame, PanelSection, Readout } from '../ui/Panel';
import { PlayerControls, useStepPlayer } from '../ui/Player';
import { HIDDEN_TEXT, type ExperimentProps } from './shared';

function parseAccesses(s: string): string[] | null {
  const keys = s.split(/[\s,]+/).filter((k) => k.length > 0);
  if (keys.length > MAX_LRU_ACCESSES || keys.some((k) => k.length > LIMITS.lruKey)) return null;
  return keys;
}

export function LruExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<LruViz>) {
  const { colors } = useTheme();
  const { capacity, accesses } = viz.params;
  const [draft, setDraft] = useState(accesses.join(' '));
  const trace = useMemo(() => simulateLru(capacity, accesses), [capacity, accesses]);
  // Frame 0 is the empty cache; frame k shows the state after access k.
  const player = useStepPlayer(accesses.length + 1, 700);
  const k = hidden ? 0 : compact ? accesses.length : player.index;
  const event = k > 0 ? trace.events[k - 1]! : null;
  const cache = event?.cache ?? [];
  const sofar = trace.events.slice(0, k);
  const counts = {
    hits: sofar.filter((e) => e.hit).length,
    misses: sofar.filter((e) => !e.hit).length,
    evictions: sofar.filter((e) => e.evicted != null).length,
  };
  const parsed = parseAccesses(draft);

  const canvas = (
    <View style={{ gap: space[4] }}>
      <View style={[styles.stage, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
        <Text variant="label" tone="secondary">
          Accesses
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.seq}>
          {accesses.map((key, i) => {
            const e = trace.events[i]!;
            const done = i < k;
            const current = i === k - 1;
            return (
              <View
                key={i}
                style={[
                  styles.access,
                  { borderColor: current ? colors.primary : colors.hairline, backgroundColor: done ? colors.raised : 'transparent', opacity: done || hidden ? 1 : 0.5 },
                ]}
              >
                <Text variant="mono" tone={current ? 'accent' : 'primary'}>
                  {key}
                </Text>
                <Text variant="caption" tone={done && e.hit ? 'primary' : 'muted'}>
                  {done ? (e.hit ? 'hit' : 'miss') : ' '}
                </Text>
              </View>
            );
          })}
        </ScrollView>
        <Text variant="label" tone="secondary" style={{ marginTop: space[3] }}>
          Cache, most recent first
        </Text>
        <View style={styles.slots}>
          {Array.from({ length: capacity }, (_, i) => {
            const key = cache[i];
            const fresh = event && key === event.key;
            return (
              <View key={i} style={[styles.slot, { borderColor: fresh ? colors.primary : colors.hairlineStrong, backgroundColor: fresh ? colors.accentSoft : colors.surface }]}>
                <Text variant="mono" tone={key ? (fresh ? 'accent' : 'primary') : 'muted'}>
                  {key ?? '-'}
                </Text>
              </View>
            );
          })}
          <Text variant="caption" tone="muted">
            evicts from the right
          </Text>
        </View>
      </View>
      {!compact ? (
        <>
          <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
            {hidden
              ? HIDDEN_TEXT
              : event
                ? event.hit
                  ? `${event.key} is cached: a hit. It becomes most recently used.`
                  : `${event.key} is not cached: a miss. Load it${event.evicted ? ` and evict ${event.evicted}, the least recently used` : ''}.`
                : `Empty cache with room for ${capacity}.`}
          </Text>
          <PlayerControls player={player} position={`Access ${k} of ${accesses.length}`} progress={accesses.length ? k / accesses.length : 1} disabled={hidden} />
        </>
      ) : null}
    </View>
  );

  const panel = (
    <>
      <PanelSection title="Capacity">
        <SegmentedControl
          accessibilityLabel="Cache capacity"
          value={capacity}
          onChange={(c) => {
            player.reset();
            onChange({ ...viz, params: { ...viz.params, capacity: c } });
          }}
          options={[1, 2, 3, 4, 5, 6].map((c) => ({ value: c, label: String(c) }))}
        />
      </PanelSection>
      <PanelSection title="Access sequence" detail={`${accesses.length} of ${MAX_LRU_ACCESSES}`}>
        <TextField
          label="Keys, separated by spaces"
          value={draft}
          autoCapitalize="characters"
          autoCorrect={false}
          error={parsed ? null : `At most ${MAX_LRU_ACCESSES} keys of up to ${LIMITS.lruKey} characters`}
          onChangeText={(s) => {
            setDraft(s);
            const a = parseAccesses(s);
            if (a) {
              player.reset();
              onChange({ ...viz, params: { ...viz.params, accesses: a } });
            }
          }}
        />
      </PanelSection>
      {!hidden ? (
        <PanelSection title="Counts so far">
          <Readout
            rows={[
              { label: 'Evictions', value: `${counts.evictions} / ${trace.evictions}`, key: true },
              { label: 'Hits', value: `${counts.hits} / ${trace.hits}` },
              { label: 'Misses', value: `${counts.misses} / ${trace.misses}` },
              { label: 'Hit rate', value: accesses.length ? `${Math.round((100 * trace.hits) / accesses.length)} %` : '-' },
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
  stage: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[5], gap: space[2] },
  seq: { gap: space[1] },
  access: { width: 44, height: 52, borderRadius: radius.sm, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  slots: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space[2] },
  slot: { width: 56, height: 48, borderRadius: radius.sm, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
