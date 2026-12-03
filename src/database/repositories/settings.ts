import { DEFAULT_SETTINGS, type AppSettings } from '@/types/models';

import type { SqlDatabase } from '../types';

const ACCENTS = ['emerald', 'teal', 'sky', 'amber', 'rose'] as const;
const PAPER_TONES = ['white', 'ivory', 'mint', 'grey'] as const;

type SettingRow ={ key: string; value: string };

/**
 * Settings are stored one key per row as JSON. Unknown or malformed values
 * fall back to defaults instead of crashing the app.
 */
export const settingsRepo = {
  async load(db: SqlDatabase): Promise<AppSettings> {
    const rows = await db.getAllAsync<SettingRow>('SELECT key, value FROM settings');
    const stored: Record<string, unknown> = {};
    for (const r of rows) {
      try {
        stored[r.key] = JSON.parse(r.value);
      } catch {
        // ignore malformed value; default applies
      }
    }
    return mergeSettings(stored);
  },

  async save<K extends keyof AppSettings>(
    db: SqlDatabase,
    key: K,
    value: AppSettings[K],
    now = Date.now(),
  ): Promise<void> {
    await db.runAsync(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), now],
    );
  },

  /** Internal key/value storage for non-user-facing state (e.g. active timer). */
  async getRaw<T>(db: SqlDatabase, key: string): Promise<T | null> {
    const row = await db.getFirstAsync<SettingRow>('SELECT key, value FROM settings WHERE key = ?', [
      key,
    ]);
    if (!row) return null;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return null;
    }
  },

  async setRaw(db: SqlDatabase, key: string, value: unknown, now = Date.now()): Promise<void> {
    if (value === null || value === undefined) {
      await db.runAsync('DELETE FROM settings WHERE key = ?', [key]);
      return;
    }
    await db.runAsync(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), now],
    );
  },
};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function mergeSettings(stored: Record<string, unknown>): AppSettings {
  const out: AppSettings = structuredCloneSafe(DEFAULT_SETTINGS);
  const s = stored;
  if (typeof s.displayName === 'string') out.displayName = s.displayName;
  if (s.themePreference === 'light' || s.themePreference === 'dark' || s.themePreference === 'system')
    out.themePreference = s.themePreference;
  if (isPositiveInt(s.dailyGoalMinutes)) out.dailyGoalMinutes = s.dailyGoalMinutes;
  if (isPositiveInt(s.weeklyGoalMinutes)) out.weeklyGoalMinutes = s.weeklyGoalMinutes;
  if (s.weekStartsOn === 0 || s.weekStartsOn === 1) out.weekStartsOn = s.weekStartsOn;
  if (typeof s.sidebarCollapsed === 'boolean') out.sidebarCollapsed = s.sidebarCollapsed;
  if (typeof s.currentSemesterId === 'string' || s.currentSemesterId === null)
    out.currentSemesterId = s.currentSemesterId;
  if (typeof s.accent === 'string' && (ACCENTS as readonly string[]).includes(s.accent))
    out.accent = s.accent as AppSettings['accent'];
  if (typeof s.paperTone === 'string' && (PAPER_TONES as readonly string[]).includes(s.paperTone))
    out.paperTone = s.paperTone as AppSettings['paperTone'];
  if (s.startScreen === 'home' || s.startScreen === 'notes') out.startScreen = s.startScreen;
  if (isObject(s.focus)) {
    const f = s.focus;
    if (isPositiveInt(f.workMinutes)) out.focus.workMinutes = f.workMinutes;
    if (isPositiveInt(f.breakMinutes)) out.focus.breakMinutes = f.breakMinutes;
    if (isPositiveInt(f.longBreakMinutes)) out.focus.longBreakMinutes = f.longBreakMinutes;
    if (isPositiveInt(f.cyclesBeforeLongBreak))
      out.focus.cyclesBeforeLongBreak = f.cyclesBeforeLongBreak;
  }
  return out;
}

function isPositiveInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 100_000;
}

function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
