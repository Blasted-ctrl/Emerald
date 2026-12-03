import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarPlus, Check, Sparkles, Trash } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Divider, EmptyState, FieldLabel, PressableScale, Screen, SectionHeader, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { eventsRepo } from '@/database/repositories/events';
import { examsRepo } from '@/database/repositories/exams';
import { practiceRepo } from '@/database/repositories/practice';
import { loadDays } from '@/features/calendar/entries';
import { MaterialNotice, MaterialPicker } from '@/features/material/MaterialPicker';
import { useLayout } from '@/hooks/useLayout';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useAiConfigured } from '@/services/ai/connection';
import type { MaterialItem } from '@/services/ai/material';
import { refreshReminders } from '@/services/reminders';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { calendarDaysBetween, describeDaysUntil, format, isSameDay, weekdayNames } from '@/utils/date';

import { planSlots, sessionsFor, type Interval } from './slots';
import { aiSessions, fallbackSessions, type PlannedSession } from './topics';

type Window = 'morning' | 'afternoon' | 'evening';
const WINDOWS: Record<Window, [number, number]> = { morning: [8 * 60, 12 * 60], afternoon: [13 * 60, 17 * 60], evening: [18 * 60, 22 * 60] };

async function loadPlan(examId: string) {
  const exam = await examsRepo.get(db(), examId);
  if (!exam) return null;
  const [course, existing, weak] = await Promise.all([
    coursesRepo.get(db(), exam.courseId),
    eventsRepo.listPlan(db(), examId),
    practiceRepo.weakTopics(db(), { courseId: exam.courseId, minAnswers: 2 }),
  ]);
  return { exam, course, existing, weak: weak.filter((w) => w.accuracy < 0.8).slice(0, 8) };
}

/**
 * Plans study sessions before an exam. Free times come from the calendar
 * (classes, events, logged study), so nothing is double-booked; the AI, when
 * connected, decides what each session covers. Nothing is added to the
 * calendar until the student confirms.
 */
export function StudyPlanScreen() {
  const { examId } = useLocalSearchParams<{ examId: string }>();
  const { data, loading } = useQuery(() => loadPlan(examId), ['exams', 'events', 'practice', 'courses'], [examId]);
  if (loading) return <Screen title="" back>{null}</Screen>;
  if (!data) {
    return (
      <Screen title="Study plan" back>
        <Card>
          <EmptyState icon={CalendarPlus} title="This exam no longer exists" />
        </Card>
      </Screen>
    );
  }
  return <Planner key={examId} {...data} />;
}

function Planner({ exam, course, existing, weak }: NonNullable<Awaited<ReturnType<typeof loadPlan>>>) {
  const { colors } = useTheme();
  const { isWide } = useLayout();
  const router = useRouter();
  const now = useNow(60_000);
  const aiReady = useAiConfigured();
  const daysLeft = calendarDaysBetween(now, exam.startsAt);

  const [hours, setHours] = useState(4);
  const [length, setLength] = useState(60);
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [window, setWindow] = useState<Window>('evening');
  const [notes, setNotes] = useState(exam.notes);
  const [material, setMaterial] = useState<MaterialItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState<{ sessions: PlannedSession[]; summary: string; byAi: boolean } | null>(null);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());

  const doneCount = existing.filter((e) => e.doneAt != null).length;
  const remaining = existing.filter((e) => e.doneAt == null);

  const propose = async (useAi: boolean) => {
    setBusy(true);
    try {
      const start = Date.now();
      const span = Math.max(1, calendarDaysBetween(start, exam.startsAt) + 1);
      const calendar = await loadDays(start, span);
      // Existing blocks of this plan are replaced, so they do not count as busy.
      const busyTimes: Interval[] = calendar
        .flatMap((d) => d.entries)
        .filter((e) => !e.allDay && e.kind !== 'deadline' && !remaining.some((r) => e.key.startsWith(`v${r.id}:`)))
        .map((e) => ({ start: e.at, end: e.endAt ?? e.at + 3_600_000 }));
      const [windowStart, windowEnd] = WINDOWS[window];
      const slots = planSlots({
        from: start,
        examAt: exam.startsAt,
        days,
        windowStart,
        windowEnd,
        sessionMinutes: length,
        sessions: sessionsFor(start, exam.startsAt, hours, length),
        busy: busyTimes,
      });
      if (!slots.length) throw new Error('No free time was found before the exam with these settings. Allow more days or another time of day.');
      const result = useAi
        ? { ...(await aiSessions({ slots, examTitle: exam.title, examAt: exam.startsAt, courseName: course?.name ?? '', weak, material, notes })), byAi: true }
        : { sessions: fallbackSessions(slots, exam.title, weak), summary: '', byAi: false };
      setProposal(result);
      setExcluded(new Set());
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const accept = async () => {
    if (!proposal) return;
    const chosen = proposal.sessions.filter((_, i) => !excluded.has(i));
    if (!chosen.length) return;
    if (remaining.length) {
      const ok = await confirm({
        title: 'Replace the current plan?',
        message: `${remaining.length} upcoming ${remaining.length === 1 ? 'session is' : 'sessions are'} removed. Sessions you already ticked off stay.`,
        confirmLabel: 'Replace plan',
      });
      if (!ok) return;
    }
    try {
      await mutate(['events'], async () => {
        await eventsRepo.removePlan(db(), exam.id);
        await eventsRepo.addPlan(
          db(),
          exam.id,
          chosen.map((s) => ({
            courseId: exam.courseId,
            title: s.title,
            kind: 'study' as const,
            startsAt: s.start,
            endsAt: s.end,
            allDay: false,
            recurrence: null,
            notes: s.focus,
            reminderMinutes: 15,
          })),
        );
      });
      refreshReminders().catch(() => undefined);
      setProposal(null);
      showToast({ message: `Added ${chosen.length} study ${chosen.length === 1 ? 'session' : 'sessions'} to your calendar`, actionLabel: 'Calendar', onAction: () => router.navigate('/calendar') });
    } catch (e) {
      showError(e);
    }
  };

  const removeRemaining = async () => {
    const ok = await confirm({ title: 'Remove the upcoming sessions?', message: 'Sessions you already ticked off stay as a record.', confirmLabel: 'Remove', destructive: true });
    if (!ok) return;
    await mutate(['events'], () => eventsRepo.removePlan(db(), exam.id)).catch(showError);
    refreshReminders().catch(() => undefined);
  };

  const names = weekdayNames('short');

  const preferences = (
    <Card>
      <SectionHeader title="Your availability" />
      <View style={{ gap: space[4] }}>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text variant="body">Study time per week</Text>
            <Text variant="small" tone="secondary">
              {sessionsFor(now, exam.startsAt, hours, length)} sessions of {length} minutes until the exam
            </Text>
          </View>
          <Button label="−" size="sm" onPress={() => setHours((h) => Math.max(1, h - 1))} accessibilityHint="Less study time" />
          <Text variant="bodyMedium" tabular style={{ minWidth: 44, textAlign: 'center' }}>
            {hours}h
          </Text>
          <Button label="+" size="sm" onPress={() => setHours((h) => Math.min(30, h + 1))} accessibilityHint="More study time" />
        </View>
        <View style={{ gap: space[2] }}>
          <FieldLabel label="Session length" />
          <SegmentedControl<number>
            accessibilityLabel="Session length"
            value={length}
            onChange={setLength}
            options={[
              { value: 45, label: '45 min' },
              { value: 60, label: '1 hour' },
              { value: 90, label: '90 min' },
            ]}
          />
        </View>
        <View style={{ gap: space[2] }}>
          <FieldLabel label="Days" />
          <View style={styles.chips}>
            {[1, 2, 3, 4, 5, 6, 0].map((d) => {
              const on = days.includes(d);
              return (
                <PressableScale
                  key={d}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={weekdayNames('long')[d]}
                  onPress={() => setDays(on ? days.filter((x) => x !== d) : [...days, d])}
                  style={[styles.wd, { backgroundColor: on ? colors.accentSoft : colors.raised, borderColor: on ? colors.accent : colors.hairline }]}
                >
                  <Text variant="label" tone={on ? 'accent' : 'secondary'}>
                    {names[d]}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </View>
        <View style={{ gap: space[2] }}>
          <FieldLabel label="Time of day" />
          <SegmentedControl<Window>
            accessibilityLabel="Time of day"
            value={window}
            onChange={setWindow}
            options={[
              { value: 'morning', label: 'Morning' },
              { value: 'afternoon', label: 'Afternoon' },
              { value: 'evening', label: 'Evening' },
            ]}
          />
        </View>
        <TextField label="What the exam covers" value={notes} onChangeText={setNotes} multiline placeholder="Chapters 1–4, Laplace transforms, no formula sheet" />
        {aiReady ? (
          <View style={{ gap: space[2] }}>
            <FieldLabel label="Material (optional)" />
            <MaterialPicker value={material} onChange={setMaterial} courseId={exam.courseId} />
          </View>
        ) : null}
        {aiReady ? (
          <MaterialNotice
            items={material}
            extra={`The exam, your session times${weak.length ? ', your practice-exam topic scores' : ''} and the notes above.`}
          />
        ) : (
          <Text variant="small" tone="secondary">
            Without the AI server, sessions rotate through your weakest practice-exam topics and end with a timed practice run. Connect the AI server in Settings to have the content of each session planned from your material.
          </Text>
        )}
        <View style={styles.actions}>
          {aiReady ? <Button label="Plan without AI" variant="ghost" onPress={() => propose(false)} disabled={busy} /> : null}
          <Button
            label={aiReady ? 'Plan with AI' : 'Make a plan'}
            icon={aiReady ? Sparkles : CalendarPlus}
            variant="primary"
            loading={busy}
            disabled={!days.length || daysLeft < 1}
            onPress={() => propose(aiReady)}
          />
        </View>
      </View>
    </Card>
  );

  return (
    <Screen
      back
      title={`Plan for ${exam.title}`}
      subtitle={`${course?.name ?? ''}  ·  ${format.dateTime(exam.startsAt)}  ·  ${describeDaysUntil(exam.startsAt, now)}`}
    >
      {daysLeft < 1 ? (
        <Card>
          <EmptyState icon={CalendarPlus} title="This exam is today or over" body="Plans are made for the days before an exam." />
        </Card>
      ) : (
        <View style={[styles.columns, !isWide && styles.stack]}>
          <View style={styles.col}>{preferences}</View>
          <View style={[styles.col, { gap: space[5] }]}>
            {proposal ? (
              <Card>
                <SectionHeader title="Proposed sessions" detail={`${proposal.sessions.length - excluded.size} of ${proposal.sessions.length}`} />
                {proposal.summary ? (
                  <Text variant="small" tone="secondary" style={{ marginBottom: space[3] }}>
                    {proposal.summary}
                  </Text>
                ) : null}
                {proposal.sessions.map((s, i) => {
                  const on = !excluded.has(i);
                  const newDay = i === 0 || !isSameDay(proposal.sessions[i - 1]!.start, s.start);
                  return (
                    <View key={s.start}>
                      {i > 0 && newDay ? <Divider /> : null}
                      <PressableScale
                        static
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        onPress={() => {
                          const next = new Set(excluded);
                          if (on) next.add(i);
                          else next.delete(i);
                          setExcluded(next);
                        }}
                        style={({ pressed }) => [styles.session, { opacity: on ? 1 : 0.45, backgroundColor: pressed ? colors.raised : 'transparent' }]}
                      >
                        <View style={[styles.check, { borderColor: on ? colors.primary : colors.hairlineStrong, backgroundColor: on ? colors.primary : 'transparent' }]}>
                          {on ? <Check size={14} color={colors.onPrimary} strokeWidth={2.5} /> : null}
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text variant="mono" tone="muted" tabular>
                            {format.shortDate(s.start)}  ·  {format.time(s.start)}–{format.time(s.end)}
                          </Text>
                          <Text variant="bodyMedium">{s.title}</Text>
                          <Text variant="small" tone="secondary">
                            {s.focus}
                          </Text>
                        </View>
                      </PressableScale>
                    </View>
                  );
                })}
                <View style={[styles.actions, { marginTop: space[3] }]}>
                  <Button label="Discard" variant="ghost" onPress={() => setProposal(null)} />
                  <Button
                    label={`Add ${proposal.sessions.length - excluded.size} to calendar`}
                    icon={CalendarPlus}
                    variant="primary"
                    disabled={excluded.size === proposal.sessions.length}
                    onPress={accept}
                  />
                </View>
              </Card>
            ) : null}
            <Card>
              <SectionHeader
                title="Current plan"
                detail={existing.length ? `${doneCount} of ${existing.length} done` : undefined}
                action={remaining.length ? <Button label="Remove upcoming" icon={Trash} size="sm" variant="ghost" onPress={removeRemaining} /> : undefined}
              />
              {existing.length ? (
                existing.map((e, i) => (
                  <View key={e.id}>
                    {i > 0 ? <Divider /> : null}
                    <PressableScale
                      static
                      accessibilityRole="button"
                      onPress={() => router.push({ pathname: '/event-form', params: { id: e.id } })}
                      style={({ pressed }) => [styles.session, { backgroundColor: pressed ? colors.raised : 'transparent', opacity: e.doneAt ? 0.55 : 1 }]}
                    >
                      <View style={[styles.check, { borderColor: e.doneAt ? colors.positive : colors.hairlineStrong, backgroundColor: e.doneAt ? colors.positive : 'transparent' }]}>
                        {e.doneAt ? <Check size={14} color={colors.background} strokeWidth={2.5} /> : null}
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text variant="mono" tone="muted" tabular>
                          {format.shortDate(e.startsAt)}  ·  {format.time(e.startsAt)}
                        </Text>
                        <Text variant="bodyMedium" style={e.doneAt ? styles.done : undefined}>
                          {e.title}
                        </Text>
                      </View>
                    </PressableScale>
                  </View>
                ))
              ) : (
                <Text variant="small" tone="muted">
                  No sessions planned yet. Set your availability and make a plan; nothing is added until you confirm.
                </Text>
              )}
            </Card>
          </View>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', gap: space[5], alignItems: 'flex-start' },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  col: { flex: 1, minWidth: 0, alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  wd: { minWidth: 48, height: 36, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[2] },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] },
  session: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3], paddingVertical: space[3], paddingHorizontal: space[1], borderRadius: radius.md },
  check: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  done: { textDecorationLine: 'line-through' },
});
