import { NotebookPen, Timer, Trash } from 'lucide-react-native';
import { memo, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Button, Card, CourseTab, Divider, EmptyState, IconButton, PressableScale, SectionHeader, Text } from '@/components/ui';
import { db } from '@/database/client';
import { studySessionsRepo } from '@/database/repositories/studySessions';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, radius, space } from '@/theme/tokens';
import { format, formatDuration, isSameDay, startOfDay } from '@/utils/date';

type Session = Awaited<ReturnType<typeof studySessionsRepo.recent>>[number];

/** Groups sessions (newest first) by local day. */
export function groupByDay(sessions: Session[]): { day: number; total: number; sessions: Session[] }[] {
  const out: { day: number; total: number; sessions: Session[] }[] = [];
  for (const s of sessions) {
    const day = startOfDay(s.startedAt);
    const last = out[out.length - 1];
    if (last && last.day === day) {
      last.sessions.push(s);
      last.total += s.durationSeconds;
    } else out.push({ day, total: s.durationSeconds, sessions: [s] });
  }
  return out;
}

/**
 * Study history by day with daily totals. Tap a session to read or write
 * notes on it (what you covered, what to pick up next time).
 */
export function SessionHistory() {
  const [limit, setLimit] = useState(30);
  const { data } = useQuery(() => studySessionsRepo.recent(db(), limit + 1), ['sessions', 'courses'], [limit]);
  const [open, setOpen] = useState<string | null>(null);
  const shown = data?.slice(0, limit) ?? [];
  const groups = groupByDay(shown);
  const today = useNow(60_000);
  return (
    <Card>
      <SectionHeader title="History" />
      {groups.length ? (
        groups.map((g, gi) => (
          <View key={g.day} style={{ marginTop: gi > 0 ? space[4] : 0 }}>
            <View style={styles.dayHead}>
              <Text variant="label" tone="secondary" style={{ flex: 1 }}>
                {isSameDay(g.day, today) ? 'Today' : format.shortDate(g.day)}
              </Text>
              <Text variant="mono" tone="muted" tabular>
                {formatDuration(g.total)}
              </Text>
            </View>
            {g.sessions.map((s, i) => (
              <View key={s.id}>
                {i > 0 ? <Divider /> : null}
                <SessionRow session={s} expanded={open === s.id} onToggle={() => setOpen(open === s.id ? null : s.id)} />
              </View>
            ))}
          </View>
        ))
      ) : data ? (
        <EmptyState compact icon={Timer} title="No sessions yet" body="Finished focus blocks and logged study time are listed here." />
      ) : null}
      {data && data.length > limit ? (
        <View style={{ marginTop: space[3], alignItems: 'flex-start' }}>
          <Button label="Show more" size="sm" variant="ghost" onPress={() => setLimit((l) => l + 30)} />
        </View>
      ) : null}
    </Card>
  );
}

const SessionRow = memo(function SessionRow({ session: s, expanded, onToggle }: { session: Session; expanded: boolean; onToggle: () => void }) {
  const { colors } = useTheme();
  return (
    <View>
      <PressableScale
        static
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityHint="Shows the notes for this session"
        onPress={onToggle}
        style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
      >
        {s.courseColor ? <CourseTab color={s.courseColor} height={32} /> : <View style={{ width: 3 }} />}
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="body" numberOfLines={1}>
            {s.goal || s.courseName || 'Unfiled session'}
          </Text>
          <Text variant="small" tone="secondary" numberOfLines={1}>
            {[format.time(s.startedAt), s.goal && s.courseName ? s.courseName : null, s.kind === 'manual' ? 'Logged manually' : s.completed ? null : 'Ended early']
              .filter(Boolean)
              .join('  ·  ')}
          </Text>
          {!expanded && s.notes ? (
            <Text variant="small" tone="muted" numberOfLines={1}>
              {s.notes}
            </Text>
          ) : null}
        </View>
        {s.notes ? <NotebookPen size={14} color={colors.textMuted} strokeWidth={1.75} /> : null}
        <Text variant="mono" tone="secondary" tabular>
          {formatDuration(s.durationSeconds)}
        </Text>
      </PressableScale>
      {expanded ? <NotesEditor key={s.id} session={s} /> : null}
    </View>
  );
});

function NotesEditor({ session: s }: { session: Session }) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState(s.notes);
  const save = () => {
    if (draft.trim() === s.notes.trim()) return;
    mutate(['sessions'], () => studySessionsRepo.updateNotes(db(), s.id, draft)).catch(showError);
  };
  return (
    <View style={styles.notes}>
      <TextInput
        value={draft}
        onChangeText={setDraft}
        onBlur={save}
        multiline
        placeholder="What did you cover? What should you pick up next time?"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Session notes"
        style={[styles.input, { color: colors.text, backgroundColor: colors.raised, borderColor: colors.hairline, fontFamily: fontFamily.regular }]}
      />
      <View style={styles.notesActions}>
        <IconButton
          icon={Trash}
          label="Delete session"
          size={36}
          tone="danger"
          onPress={async () => {
            const ok = await confirm({
              title: 'Delete this session?',
              message: `${formatDuration(s.durationSeconds)} will be removed from your study totals. This cannot be undone.`,
              confirmLabel: 'Delete',
              destructive: true,
            });
            if (ok) mutate(['sessions'], () => studySessionsRepo.remove(db(), s.id)).catch(showError);
          }}
        />
        <View style={{ flex: 1 }} />
        <Button label="Save note" size="sm" onPress={save} disabled={draft.trim() === s.notes.trim()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dayHead: { flexDirection: 'row', alignItems: 'center', paddingVertical: space[1] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56, paddingHorizontal: space[1], borderRadius: radius.md },
  notes: { gap: space[2], paddingLeft: space[4], paddingBottom: space[3] },
  input: { minHeight: 72, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, padding: space[3], fontSize: 15, lineHeight: 22, textAlignVertical: 'top' },
  notesActions: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
