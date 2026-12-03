/**
 * When automatic backups run. Pure, so the rules are testable without a
 * device: the app checks `isBackupDue` when it starts and whenever it comes
 * back to the foreground, and makes a snapshot if one is due.
 */
export type BackupFrequency = 'off' | 'daily' | 'weekly';

export type BackupSchedule = {
  frequency: BackupFrequency;
  /** Automatic snapshots kept on the device (the oldest is removed first). */
  keep: number;
};

/** Settings raw key holding the schedule. */
export const SCHEDULE_KEY = 'backup.schedule';

export const DEFAULT_SCHEDULE: BackupSchedule = { frequency: 'off', keep: 5 };
export const MIN_KEEP = 1;
export const MAX_KEEP = 30;

const HOUR = 3_600_000;
const INTERVAL: Record<Exclude<BackupFrequency, 'off'>, number> = { daily: 24 * HOUR, weekly: 7 * 24 * HOUR };
/**
 * A day is "due" a little early so a backup made at 9:05 yesterday does not
 * slip to 9:10 today, 9:20 tomorrow and so on when the app opens at about
 * the same time each day.
 */
const SLACK = 2 * HOUR;

/** Reads a stored schedule, falling back to defaults for anything missing or out of range. */
export function parseSchedule(raw: unknown): BackupSchedule {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SCHEDULE };
  const r = raw as Record<string, unknown>;
  const frequency: BackupFrequency =
    r.frequency === 'daily' || r.frequency === 'weekly' || r.frequency === 'off' ? r.frequency : DEFAULT_SCHEDULE.frequency;
  const keepRaw = typeof r.keep === 'number' && Number.isFinite(r.keep) ? Math.round(r.keep) : DEFAULT_SCHEDULE.keep;
  return { frequency, keep: Math.min(MAX_KEEP, Math.max(MIN_KEEP, keepRaw)) };
}

/**
 * True when an automatic backup should run now. `lastAuto` is the time of the
 * newest automatic snapshot (null when there is none). A clock that moved
 * backwards (lastAuto in the future) counts as due, so a wrong date cannot
 * stop backups for weeks.
 */
export function isBackupDue(schedule: BackupSchedule, lastAuto: number | null, now: number): boolean {
  if (schedule.frequency === 'off') return false;
  if (lastAuto == null) return true;
  if (lastAuto > now + HOUR) return true;
  return now - lastAuto >= INTERVAL[schedule.frequency] - SLACK;
}

/** When the next automatic backup is expected, or null when they are off. */
export function nextBackupAt(schedule: BackupSchedule, lastAuto: number | null, now: number): number | null {
  if (schedule.frequency === 'off') return null;
  if (isBackupDue(schedule, lastAuto, now) || lastAuto == null) return now;
  return lastAuto + INTERVAL[schedule.frequency] - SLACK;
}
