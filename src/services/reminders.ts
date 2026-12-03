import { Platform } from 'react-native';
import { create } from 'zustand';

import { db } from '@/database/client';
import { assignmentsRepo } from '@/database/repositories/assignments';
import { eventsRepo } from '@/database/repositories/events';
import { examsRepo } from '@/database/repositories/exams';
import { settingsRepo } from '@/database/repositories/settings';
import { format } from '@/utils/date';

import { cancelScheduled, scheduleAt } from './notifications';

/**
 * Local reminders for calendar events, assignment deadlines and exams.
 *
 * Android caps how far ahead apps should schedule alarms, and repeating
 * events have no end, so instead of scheduling everything once this
 * re-plans the next two weeks whenever the app starts, returns to the
 * foreground or the underlying data changes. Each run cancels what the
 * previous run scheduled, so nothing is ever duplicated or left stale.
 */

export type ReminderPrefs = {
  /** Minutes before an assignment is due, or null for no reminder. */
  deadlineLead: number | null;
  /** Minutes before an exam starts, or null. */
  examLead: number | null;
  /** Whether events' own reminders are used. */
  events: boolean;
};

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = { deadlineLead: 24 * 60, examLead: 24 * 60, events: true };

const PREFS_KEY = 'reminders.prefs';
const SCHEDULED_KEY = 'reminders.scheduled';
const HORIZON_MS = 14 * 86_400_000;
const MAX_SCHEDULED = 64;

export type PlannedReminder = { at: number; title: string; body: string };

type Store = ReminderPrefs & {
  loaded: boolean;
  load: () => Promise<void>;
  save: (patch: Partial<ReminderPrefs>) => Promise<void>;
};

export const useReminderPrefs = create<Store>((set, get) => ({
  ...DEFAULT_REMINDER_PREFS,
  loaded: false,
  load: async () => {
    const stored = await settingsRepo.getRaw<Partial<ReminderPrefs>>(db(), PREFS_KEY);
    set({ ...DEFAULT_REMINDER_PREFS, ...(stored ?? {}), loaded: true });
  },
  save: async (patch) => {
    set(patch);
    const { deadlineLead, examLead, events } = get();
    await settingsRepo.setRaw(db(), PREFS_KEY, { deadlineLead, examLead, events });
    refreshReminders().catch(() => undefined);
  },
}));

const lead = (minutes: number) =>
  minutes === 0 ? 'now' : minutes < 60 ? `in ${minutes} minutes` : minutes < 24 * 60 ? `in ${Math.round(minutes / 60)} ${minutes === 60 ? 'hour' : 'hours'}` : minutes === 24 * 60 ? 'tomorrow' : `in ${Math.round(minutes / 1440)} days`;

/** What should be reminded between `now` and the horizon. Pure apart from reading the database. */
export async function planReminders(prefs: ReminderPrefs, now = Date.now()): Promise<PlannedReminder[]> {
  const until = now + HORIZON_MS;
  const out: PlannedReminder[] = [];

  if (prefs.events) {
    // Look back by the longest reminder (a week) so reminders before the horizon start are found.
    for (const o of await eventsRepo.occurrences(db(), now, until + 7 * 86_400_000)) {
      const m = o.event.reminderMinutes;
      if (m == null || o.event.doneAt != null) continue;
      const at = (o.event.allDay ? new Date(o.startsAt).setHours(8, 0, 0, 0) : o.startsAt) - (o.event.allDay ? 0 : m * 60_000);
      if (at <= now || at > until) continue;
      out.push({
        at,
        title: o.event.title,
        body: o.event.allDay ? `Today${o.event.courseName ? `  ·  ${o.event.courseName}` : ''}` : `Starts ${lead(m)}, ${format.time(o.startsAt)}${o.event.courseName ? `  ·  ${o.event.courseName}` : ''}`,
      });
    }
  }

  if (prefs.deadlineLead != null) {
    const leadMs = prefs.deadlineLead * 60_000;
    for (const a of await assignmentsRepo.listDueBetween(db(), now + leadMs, until + leadMs)) {
      if (a.status === 'done' || a.dueAt == null) continue;
      const at = a.dueAt - leadMs;
      if (at <= now) continue;
      out.push({ at, title: `${a.title} is due ${lead(prefs.deadlineLead)}`, body: `${a.course.code || a.course.name}  ·  due ${format.dateTime(a.dueAt)}` });
    }
  }

  if (prefs.examLead != null) {
    const leadMs = prefs.examLead * 60_000;
    for (const e of await examsRepo.listBetween(db(), now + leadMs, until + leadMs)) {
      const at = e.startsAt - leadMs;
      if (at <= now) continue;
      out.push({ at, title: `${e.title} ${lead(prefs.examLead)}`, body: [e.course.code || e.course.name, format.dateTime(e.startsAt), e.location].filter(Boolean).join('  ·  ') });
    }
  }

  return out.sort((a, b) => a.at - b.at).slice(0, MAX_SCHEDULED);
}

let running: Promise<void> = Promise.resolve();

/** Cancels the previous plan and schedules the current one. Safe to call often; runs are serialised. */
export function refreshReminders(): Promise<void> {
  running = running.then(async () => {
    if (Platform.OS === 'web') return;
    const store = useReminderPrefs.getState();
    if (!store.loaded) await store.load();
    const previous = (await settingsRepo.getRaw<string[]>(db(), SCHEDULED_KEY)) ?? [];
    for (const id of previous) await cancelScheduled(id);
    const plan = await planReminders(useReminderPrefs.getState());
    const ids: string[] = [];
    for (const r of plan) {
      const id = await scheduleAt(r.at, r.title, r.body);
      if (id) ids.push(id);
      // Without permission nothing can be scheduled; stop asking for every item.
      else if (ids.length === 0) break;
    }
    await settingsRepo.setRaw(db(), SCHEDULED_KEY, ids);
  }).catch(() => undefined);
  return running;
}
