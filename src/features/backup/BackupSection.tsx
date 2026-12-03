import { Download, FileSpreadsheet, RotateCcw, Undo2 } from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Divider, SectionHeader, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import {
  backUpNow,
  backupSupported,
  chooseBackupFile,
  describeCounts,
  exportMyData,
  formatBytes,
  getLastBackupTime,
  inspectBackupFile,
  restoreFromBackup,
  safetyBackups,
  totalFileBytes,
  type ChosenBackup,
  type SafetyBackup,
} from '@/services/backup';
import { ALL_TABLES, useDataStore } from '@/stores/dataStore';
import { confirm, readableError, showError, showToast } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';

import { reloadAfterRestore } from './reload';
import { backupIsStale, BACKUP_REMINDER_DAYS, formatDateTime, relativeTime } from './format';

type Busy = 'backup' | 'restore' | 'export' | 'inspect' | null;

/**
 * Settings card for backups, restore and data export. Self-contained: mount
 * it in the Settings screen as `<BackupSection />`.
 */
export function BackupSection() {
  const { data: lastBackup, reload } = useQuery(() => getLastBackupTime(), ['settings']);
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

  const restore = (chosen: ChosenBackup, isUndo: boolean) =>
    run('restore', async () => {
      const m = chosen.manifest;
      const created = Date.parse(m.createdAt);
      const files = m.files.length;
      const details = [
        `Backup from ${formatDateTime(created)} (${relativeTime(created)}), Emerald ${m.appVersion}`,
        ...describeCounts(m.counts),
        files ? `${files} file${files === 1 ? '' : 's'} (PDFs and images), ${formatBytes(totalFileBytes(m))}` : 'No PDFs or images',
      ];
      if (m.missingFiles.length)
        details.push(`${m.missingFiles.length} file${m.missingFiles.length === 1 ? ' was' : 's were'} already missing when this backup was made`);
      const ok = await confirm({
        title: isUndo ? 'Undo the last restore?' : 'Restore this backup?',
        message:
          'This replaces everything on this device (notes, PDFs, flashcards, exams and progress) with the backup. ' +
          'Emerald first saves a copy of your current data inside the app, so you can undo this from here.',
        details,
        confirmLabel: 'Replace my data',
        destructive: true,
      });
      if (!ok) return;
      await restoreFromBackup(chosen.uri, (p) => setStatus(p.message));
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
      <ActionRow
        label="Export my data"
        detail="Courses, tasks, exams, study time and flashcards as CSV, practice exams as JSON, tutor chats and study guides as Markdown. For reading elsewhere, not for restoring. Notebooks export as PDF from each notebook."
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
});
