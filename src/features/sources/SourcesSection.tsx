import { RotateCcw, X } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Card, Divider, IconButton, SectionHeader, SegmentedControl, Text } from '@/components/ui';
import { db } from '@/database/client';
import { jobsRepo, type Job } from '@/database/repositories/jobs';
import { sourcesRepo } from '@/database/repositories/sources';
import { useQuery } from '@/hooks/useQuery';
import { useAiConnection } from '@/services/ai/connection';
import { cancelJob, retryJob, sweepNow } from '@/services/jobs/background';
import { showError } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';

import { JOB_KINDS } from './jobs';
import { LIVE_DELAYS, LIVE_LIMITS, useSourcePrefs } from './prefs';

const DAY = 24 * 60 * 60_000;

const JOB_LABELS: Record<string, string> = {
  [JOB_KINDS.index]: 'Index',
  [JOB_KINDS.embed]: 'Semantic vectors',
  [JOB_KINDS.transcribe]: 'Read handwriting',
};

function Row({ label, detail, children }: { label: string; detail?: string; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text variant="body">{label}</Text>
        {detail ? (
          <Text variant="small" tone="secondary">
            {detail}
          </Text>
        ) : null}
      </View>
      <View style={styles.rowControl}>{children}</View>
    </View>
  );
}

function OnOff({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ width: 160 }}>
      <SegmentedControl<'off' | 'on'>
        accessibilityLabel={label}
        value={value ? 'on' : 'off'}
        onChange={(v) => onChange(v === 'on')}
        options={[
          { value: 'off', label: 'Off' },
          { value: 'on', label: 'On' },
        ]}
      />
    </View>
  );
}

function JobRow({ job }: { job: Job }) {
  const label = JOB_LABELS[job.kind] ?? job.kind;
  const state =
    job.status === 'running'
      ? `${job.progressLabel ?? 'Running'} · ${Math.round(job.progress * 100)}%`
      : job.status === 'failed'
        ? `Failed: ${job.lastError ?? 'unknown error'}`
        : job.lastError
          ? `Waiting: ${job.lastError}`
          : 'Queued';
  return (
    <View style={styles.job}>
      <View style={styles.rowText}>
        <Text variant="small">{label}</Text>
        <Text variant="caption" tone={job.status === 'failed' ? 'danger' : 'muted'} numberOfLines={2}>
          {state}
        </Text>
      </View>
      {job.status === 'failed' ? (
        <IconButton icon={RotateCcw} label={`Retry ${label}`} size={32} onPress={() => void retryJob(job.id).catch(showError)} />
      ) : (
        <IconButton icon={X} label={`Cancel ${label}`} size={32} onPress={() => void cancelJob(job.id).catch(showError)} />
      )}
    </View>
  );
}

/**
 * Sources, search and assistance: what is indexed, how search works on this
 * device, recent retrieval metrics, the background queue, and the opt-in
 * features that send material to the AI server.
 */
export function SourcesSection() {
  const prefs = useSourcePrefs();
  const privacy = useAiConnection((s) => s.privacy);
  const metrics = useQuery(
    async () => ({
      m: await sourcesRepo.metrics(db(), Date.now() - 7 * DAY),
      mode: await sourcesRepo.lexicalMode(db()),
      counts: await jobsRepo.counts(db()),
      jobs: await jobsRepo.list(db(), { limit: 8 }),
    }),
    ['sources', 'jobs'],
  );
  const d = metrics.data;
  const update = (patch: Parameters<typeof prefs.update>[0]) => {
    prefs
      .update(patch)
      .then(() => sweepNow())
      .catch(showError);
  };

  return (
    <Card>
      <SectionHeader title="Sources and assistance" />
      <Text variant="small" tone="secondary">
        {d
          ? `${d.m.sources} items indexed in ${d.m.chunks} passages. Keyword search ${d.mode === 'fts5' ? 'uses SQLite full-text search (FTS5)' : 'uses a simpler word match on this device (no FTS5)'} and works offline.`
          : 'Loading…'}
      </Text>
      {d && d.m.requests ? (
        <Text variant="caption" tone="muted">
          Last 7 days: {d.m.requests} requests · {d.m.cacheHits} reused a cached scope · {d.m.ragRequests} used retrieval · {d.m.semanticRequests} used
          semantic search · about {d.m.avgContextTokens} tokens of material each · {d.m.avgRetrievalMs} ms to gather
        </Text>
      ) : null}
      <Divider />
      <Row
        label="Semantic search"
        detail={`Finds passages by meaning, not just words. Indexed text is sent to your AI server for embeddings.${
          prefs.semanticSearch && d ? ` ${d.m.embeddedChunks} of ${d.m.chunks} passages done.` : ''
        }`}
      >
        <OnOff label="Semantic search" value={prefs.semanticSearch} onChange={(v) => update({ semanticSearch: v })} />
      </Row>
      <Divider />
      <Row
        label="Read handwriting for search"
        detail={`Sends handwritten pages to your AI server to be read, so they can be searched and cited. Readings are marked as AI readings.${
          prefs.readHandwriting && d ? ` ${d.m.transcripts} pages read.` : ''
        }`}
      >
        <OnOff label="Read handwriting for search" value={prefs.readHandwriting} onChange={(v) => update({ readHandwriting: v })} />
      </Row>
      <Divider />
      <Row
        label="Live assistance"
        detail="Off by default. When you pause writing in a notebook, the new work is checked once and a note appears only if something looks wrong. It never writes in your notes."
      >
        <OnOff label="Live assistance" value={prefs.live.enabled} onChange={(v) => update({ live: { enabled: v } })} />
      </Row>
      {prefs.live.enabled ? (
        <>
          <Row label="Check after a pause of">
            <View style={{ width: 220 }}>
              <SegmentedControl<number>
                accessibilityLabel="Pause before a live check"
                value={prefs.live.delaySec}
                onChange={(v) => update({ live: { delaySec: v } })}
                options={LIVE_DELAYS.map((s) => ({ value: s, label: `${s} s` }))}
              />
            </View>
          </Row>
          <Row label="At most, per hour">
            <View style={{ width: 220 }}>
              <SegmentedControl<number>
                accessibilityLabel="Live checks per hour"
                value={prefs.live.maxPerHour}
                onChange={(v) => update({ live: { maxPerHour: v } })}
                options={LIVE_LIMITS.map((n) => ({ value: n, label: String(n) }))}
              />
            </View>
          </Row>
        </>
      ) : null}
      {privacy === 'local-only' ? (
        <Text variant="caption" tone="muted">
          Local only is on: nothing is sent unless your server has a local model. Keyword search keeps working.
        </Text>
      ) : null}
      {d && d.jobs.length ? (
        <>
          <Divider />
          <Text variant="label" tone="secondary">
            Background work · {d.counts.queued + d.counts.running} waiting{d.counts.failed ? ` · ${d.counts.failed} failed` : ''}
          </Text>
          <View style={{ gap: space[1] }}>
            {d.jobs.map((j) => (
              <JobRow key={j.id} job={j} />
            ))}
          </View>
        </>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56, paddingVertical: space[2], flexWrap: 'wrap' },
  rowText: { flex: 1, gap: 2, minWidth: 0 },
  rowControl: { flexShrink: 0 },
  job: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
