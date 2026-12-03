const DAY = 24 * 60 * 60 * 1000;

/** Backups older than this get a gentle reminder. */
export const BACKUP_REMINDER_DAYS = 14;

/** "just now", "5 minutes ago", "yesterday", "12 days ago", then a date. */
export function relativeTime(ms: number, now = Date.now()): string {
  const diff = Math.max(0, now - ms);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(diff / DAY);
  if (days === 1) return 'yesterday';
  if (days < 60) return `${days} days ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function backupIsStale(lastBackup: number | null, now = Date.now()): boolean {
  return lastBackup == null || now - lastBackup > BACKUP_REMINDER_DAYS * DAY;
}

export function formatDateTime(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
