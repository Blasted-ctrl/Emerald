import { DatabaseBackup, Download, FileSpreadsheet, RotateCcw, Share2, Undo2 } from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Divider, IconButton, SectionHeader, SegmentedControl, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import {
  autoBackups,
  backUpNow,
  backupSupported,
  chooseBackupFile,
  describeCounts,
  exportMyData,
  formatBytes,
  getBackupSchedule,
  getLastBackupTime,
  inspectBackupFile,
  nextBackupAt,
  previewBackupFile,
  restoreFromAutoBackup,
  restoreFromBackup,
  safetyBackups,
  setBackupSchedule,
  shareAutoBackup,
  snapshotNow,
  totalFileBytes,
  type AutoSnapshot,
  type BackupFrequency,
  type BackupManifest,
  type BackupSchedule,
  type ChosenBackup,
  type SafetyBackup,
} from '@/services/backup';
import { ALL_TABLES, useDataStore } from '@/stores/dataStore';
import { confirm, readableError, showError, showToast } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';

import { reloadAfterRestore } from './reload';
import { backupIsStale, BACKUP_REMINDER_DAYS, formatDateTime, relativeTime } from './format';

type Busy = 'backup' | 'restore' | 'export' | 'inspect' | 'auto' | null;

const KEEP_OPTIONS = [3, 5, 10] as const;
const SHOWN_SNAPSHOTS = 5;

/** "in about 5 hours", "in 3 days". */
function untilText(ms: number): string {
  const hours = Math.max(1, Math.round(ms / 3_600_000));
  if (hours < 24) return `in about ${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.round(hours / 24);
  return `in ${days} day${days === 1 ? '' : 's'}`;
}

/** The lines a restore confirmation shows: what the backup holds, compared with this device where possible. */
async function restoreDetails(m: BackupManifest, uri: string | null): Promise<string[]> {
  const created = Date.parse(m.createdAt);
  const files = m.files.length;
  const head = `Backup from ${formatDateTime(created)} (${relativeTime(created)}), Emerald ${m.appVersion}`;
  const tail = [
    files ? `${files} file${files === 1 ? '' : 's'} (PDFs and images), ${formatBytes(totalFileBytes(m))}` : 'No PDFs or images',
  ];
  if (m.missingFiles.length)
    tail.push(`${m.missingFiles.length} file${m.missingFiles.length === 1 ? ' was' : 's were'} already missing when this backup was made`);
  if (uri) {
    try {
      const p = await previewBackupFile(uri);
      return [
        head,
        ...p.rows.map((r) => `${r.label}: ${r.backup.toLocaleString()} in the backup, ${r.current.toLocaleString()} now`),
        ...p.samples.map((s) => `${s.label}: ${s.titles.join(', ')}`),
        ...tail,
      ];
    } catch {
      // Fall back to the manifest's counts.
    }
  }
  return [head, ...describeCounts(m.counts), ...tail];
}

/**
 * Settings card for backups, restore and data export. Self-contained: mount
 * it in the Settings screen as `<BackupSection />`.
 */
export function BackupSection() {
  const { data: lastBackup, reload } = useQuery(() => getLastBackupTime(), ['settings']);
  const scheduleQ = useQuery(() => getBackupSchedule(), ['settings']);
  const autosQ = useQuery(() => autoBackups(), ['settings']);
  const [busy, setBusy] = useState<Busy>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'accent' | 'danger' | 'secondary'; text: string } | null>(null);
  const [safety, setSafety] = useState<SafetyBackup[]>(listSafety);
  const [now, setNow] = useState(() => Date.now());

  const refreshSafety = () => setSafety(listSafety());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const run = async (kind: Exclude<Busy, null>, task: () => Promise<void>) => {
    setBusy(kind);
    setNotice(null);
    setStatus(null);
    try {
      await task();
    } catch (e) {
      setNotice({ tone: 'danger', text: readableError(e) });
      showError(e);
    } finally {
      setBusy(null);
      setStatus(null);
      setNow(Date.now());
    }
  };

  const backUp = () =>
    run('backup', async () => {
      const r = await backUpNow((p) => setStatus(p.message));
      useDataStore.getState().invalidate('settings');
      reload();
      const text = `Backup made: ${formatBytes(r.bytes)}, ${r.files} file${r.files === 1 ? '' : 's'}.`;
      setNotice({ tone: 'accent', text });
      showToast({ message: text });
    });

  const exportData = () =>
    run('export', async () => {
      const r = await exportMyData((p) => setStatus(p.message));
      showToast({ message: `Exported ${r.files} files (${formatBytes(r.bytes)})` });
    });

  const restore = (chosen: ChosenBackup | { auto: AutoSnapshot }, isUndo: boolean) =>
    run('restore', async () => {
      const auto = 'auto' in chosen ? chosen.auto : null;
      const m = auto ? auto.manifest : (chosen as ChosenBackup).manifest;
      setStatus('Comparing the backup with this device…');
      const details = await restoreDetails(m, auto ? null : (chosen as ChosenBackup).uri);
      setStatus(null);
      const ok = await confirm({
        title: isUndo ? 'Undo the last restore?' : auto ? 'Restore this automatic backup?' : 'Restore this backup?',
        message:
          'This replaces everything on this device (notes, PDFs, flashcards, exams and progress) with the backup. ' +
          'Emerald first saves a copy of your current data inside the app, so you can undo this from here.',
        details,
        confirmLabel: 'Replace my data',
        destructive: true,
      });
      if (!ok) return;
      if (auto) await restoreFromAutoBackup(auto.id, (p) => setStatus(p.message));
      else await restoreFromBackup((chosen as ChosenBackup).uri, (p) => setStatus(p.message));
      await reloadAfterRestore();
      useDataStore.getState().invalidate(...ALL_TABLES);
      reload();
      refreshSafety();
      setNotice({
        tone: 'accent',
        text: 'Restore complete. Close and reopen Emerald so every screen shows the restored data. Your previous data is saved below as “Undo last restore”.',
      });
      showToast({ message: 'Restore complete. Restart Emerald to finish.' });
    });

  const pickAndRestore = async () => {
    setBusy('inspect');
    setNotice(null);
    setStatus('Checking the backup…');
    let chosen: ChosenBackup | null = null;
    try {
      chosen = await chooseBackupFile();
    } catch (e) {
      setNotice({ tone: 'danger', text: readableError(e) });
      showError(e);
    } finally {
      setBusy(null);
      setStatus(null);
    }
    if (chosen) await restore(chosen, false);
  };

  const undoRestore = async () => {
    const latest = safety[0];
    if (!latest) return;
    setBusy('inspect');
    setStatus('Checking the saved copy…');
    let chosen: ChosenBackup | null = null;
    try {
      const info = await inspectBackupFile(latest.uri);
      chosen = { ...info, uri: latest.uri, name: latest.name };
    } catch (e) {
      showError(e);
    } finally {
      setBusy(null);
      setStatus(null);
    }
    if (chosen) await restore(chosen, true);
  };

  const saveSchedule = async (next: BackupSchedule) => {
    try {
      await setBackupSchedule(next);
      useDataStore.getState().invalidate('settings');
    } catch (e) {
      showError(e);
    }
  };

  const autoNow = () =>
    run('auto', async () => {
      const r = await snapshotNow((p) => setStatus(p.message));
      useDataStore.getState().invalidate('settings');
      const text = `Saved on this device. ${formatBytes(r.addedBytes)} added, ${r.reusedFiles} unchanged file${r.reusedFiles === 1 ? '' : 's'} reused.`;
      setNotice({ tone: 'accent', text });
      showToast({ message: 'Automatic backup saved' });
    });

  const shareAuto = (s: AutoSnapshot) =>
    run('auto', async () => {
      await shareAutoBackup(s, (p) => setStatus(p.message));
    });

  const schedule = scheduleQ.data;
  const snapshots = autosQ.data?.snapshots ?? [];
  const next = schedule ? nextBackupAt(schedule, snapshots[0]?.createdAt ?? null, now) : null;
  const stale = backupIsStale(lastBackup ?? null, now);
  const detail = lastBackup ? `Last backup ${relativeTime(lastBackup, now)}` : 'No backup yet';
  const anyBusy = busy !== null;

  return (
    <Card>
      <SectionHeader title="Backup and restore" detail={detail} />
      <Text variant="small" tone="secondary">
        A backup is one .emerald file with all your notes, handwriting, PDFs, flashcards, exams and progress. Save it to
        Google Drive, Files or a computer. It does not contain your AI access token; enter it again after restoring on a
        new device.
      </Text>
      {!backupSupported ? (
        <Text variant="small" tone="muted" style={styles.gap}>
          Backups need the Emerald app on Android.
        </Text>
      ) : stale ? (
        <Text variant="small" tone="warning" style={styles.gap}>
          {lastBackup
            ? `Your last backup is more than ${BACKUP_REMINDER_DAYS} days old. A fresh one takes a minute.`
            : 'You have not made a backup yet. If this tablet is lost or reset, a backup is the only way to get your work back.'}
        </Text>
      ) : null}
      <View style={{ height: space[3] }} />
      <Divider />
      <ActionRow
        label="Full backup"
        detail="Makes the file and opens the share sheet so you can choose where to keep it"
      >
        <Button
          label="Back up now"
          variant="primary"
          icon={Download}
          loading={busy === 'backup'}
          disabled={!backupSupported || anyBusy}
          onPress={backUp}
        />
      </ActionRow>
      <Divider />
      <ActionRow label="Restore from a backup" detail="Shows what the backup contains before anything changes">
        <Button
          label="Restore from backup…"
          icon={RotateCcw}
          loading={busy === 'restore' || busy === 'inspect'}
          disabled={!backupSupported || anyBusy}
          onPress={pickAndRestore}
        />
      </ActionRow>
      {safety[0] ? (
        <>
          <Divider />
          <ActionRow
            label="Undo last restore"
            detail={`Puts back the data that was here before the restore${
              safety[0].createdAt ? ` on ${formatDateTime(safety[0].createdAt)}` : ''
            }${safety[0].size ? ` (${formatBytes(safety[0].size)})` : ''}`}
          >
            <Button label="Undo restore" variant="ghost" icon={Undo2} disabled={anyBusy} onPress={undoRestore} />
          </ActionRow>
        </>
      ) : null}
      <Divider />
      <View style={styles.block}>
        <Text variant="body">Automatic backups on this device</Text>
        <Text variant="small" tone="secondary">
          Saved inside Emerald while you use it. Only new or changed files are copied, so they take little space. They
          protect against mistakes, not against losing the tablet: keep making full backups too.
        </Text>
        {schedule ? (
          <View style={styles.controls}>
            <SegmentedControl<BackupFrequency>
              accessibilityLabel="How often"
              value={schedule.frequency}
              onChange={(frequency) => saveSchedule({ ...schedule, frequency })}
              options={[
                { value: 'off', label: 'Off' },
                { value: 'daily', label: 'Daily' },
                { value: 'weekly', label: 'Weekly' },
              ]}
            />
            <SegmentedControl<number>
              accessibilityLabel="How many to keep"
              value={(KEEP_OPTIONS as readonly number[]).includes(schedule.keep) ? schedule.keep : 5}
              onChange={(keep) => saveSchedule({ ...schedule, keep })}
              options={KEEP_OPTIONS.map((k) => ({ value: k, label: `Keep ${k}` }))}
            />
          </View>
        ) : null}
        <Text variant="small" tone="muted">
          {schedule?.frequency === 'off'
            ? 'Off. Turn on daily or weekly to have Emerald keep copies for you.'
            : next != null && next > now
              ? `Next one ${untilText(next - now)}.`
              : 'Next one in a few moments.'}
          {autosQ.data?.bytes ? ` Using ${formatBytes(autosQ.data.bytes)}.` : ''}
        </Text>
        {snapshots.slice(0, SHOWN_SNAPSHOTS).map((s) => (
          <View key={s.id} style={styles.snapshot}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="label" numberOfLines={1}>
                {formatDateTime(s.createdAt)}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {relativeTime(s.createdAt, now)} · {describeCounts(s.manifest.counts).slice(0, 3).join(', ') || 'Empty'}
              </Text>
            </View>
            <IconButton
              icon={Share2}
              label={`Save a copy of the backup from ${formatDateTime(s.createdAt)}`}
              size={36}
              disabled={anyBusy}
              onPress={() => shareAuto(s)}
            />
            <IconButton
              icon={RotateCcw}
              label={`Restore the backup from ${formatDateTime(s.createdAt)}`}
              size={36}
              disabled={anyBusy}
              onPress={() => restore({ auto: s }, false)}
            />
          </View>
        ))}
        <View style={styles.inlineAction}>
          <Button
            label="Save one now"
            size="sm"
            variant="secondary"
            icon={DatabaseBackup}
            loading={busy === 'auto'}
            disabled={!backupSupported || anyBusy}
            onPress={autoNow}
          />
        </View>
      </View>
      <Divider />
      <ActionRow
        label="Export my data"
        detail="Courses, tasks, exams, study time and flashcards as CSV, practice exams as JSON, tutor chats and study guides as Markdown, notebooks as Markdown with their pictures and links, and a graph of linked notes and concepts. For reading elsewhere, not for restoring. Handwriting exports as PDF from each notebook."
      >
        <Button
          label="Export my data"
          icon={FileSpreadsheet}
          loading={busy === 'export'}
          disabled={!backupSupported || anyBusy}
          onPress={exportData}
        />
      </ActionRow>
      {status ? (
        <Text variant="small" tone="secondary" style={styles.gap} accessibilityLiveRegion="polite">
          {status}
        </Text>
      ) : notice ? (
        <Text variant="small" tone={notice.tone} style={styles.gap} accessibilityLiveRegion="polite">
          {notice.text}
        </Text>
      ) : null}
    </Card>
  );
}

function listSafety(): SafetyBackup[] {
  try {
    return safetyBackups();
  } catch {
    return [];
  }
}

function ActionRow({ label, detail, children }: { label: string; detail: string; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <View style={{ flex: 1, gap: 2, minWidth: 220 }}>
        <Text variant="body">{label}</Text>
        <Text variant="small" tone="secondary">
          {detail}
        </Text>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56, paddingVertical: space[2], flexWrap: 'wrap' },
  gap: { marginTop: space[3] },
  block: { gap: space[2], paddingVertical: space[3] },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  snapshot: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 48 },
  inlineAction: { flexDirection: 'row' },
});
