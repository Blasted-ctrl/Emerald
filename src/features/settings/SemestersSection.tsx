import { Trash } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Card, DateTimeField, Divider, IconButton, PressableScale, SectionHeader, Text } from '@/components/ui';
import { db } from '@/database/client';
import { semestersRepo } from '@/database/repositories/semesters';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError } from '@/stores/overlayStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { Semester } from '@/types/models';

/**
 * Semesters with their dates. Dates let Analytics show "this semester"
 * instead of the last 90 days; the current one is preferred when terms overlap.
 */
export function SemestersSection() {
  const { data } = useQuery(() => semestersRepo.list(db()), ['semesters']);
  const current = useSettingsStore((s) => s.settings.currentSemesterId);
  return (
    <Card>
      <SectionHeader title="Semesters" detail={data?.length ? String(data.length) : undefined} />
      {data?.length ? (
        <>
          <Text variant="small" tone="secondary" style={{ marginBottom: space[2] }}>
            Add start and end dates so Analytics can show the semester so far.
          </Text>
          {data.map((s, i) => (
            <View key={s.id}>
              {i > 0 ? <Divider /> : null}
              <SemesterRow semester={s} isCurrent={current === s.id} />
            </View>
          ))}
        </>
      ) : (
        <Text variant="small" tone="muted">
          Semesters are created when you type one into a course.
        </Text>
      )}
    </Card>
  );
}

function SemesterRow({ semester: s, isCurrent }: { semester: Semester; isCurrent: boolean }) {
  const { colors } = useTheme();
  const { twoColumns } = useLayout();
  const update = useSettingsStore((st) => st.update);
  const setDates = (start: number | null, end: number | null) =>
    mutate(['semesters'], () => semestersRepo.setDates(db(), s.id, start, end)).catch(showError);
  return (
    <View style={{ gap: space[2], paddingVertical: space[3] }}>
      <View style={styles.head}>
        <Text variant="bodyMedium" style={{ flex: 1 }}>
          {s.name}
        </Text>
        <PressableScale
          accessibilityRole="radio"
          accessibilityState={{ selected: isCurrent }}
          accessibilityLabel={`Make ${s.name} the current semester`}
          onPress={() => update('currentSemesterId', isCurrent ? null : s.id).catch(showError)}
          style={[styles.chip, { backgroundColor: isCurrent ? colors.accentSoft : colors.raised, borderColor: isCurrent ? colors.accent : colors.hairline }]}
        >
          <Text variant="label" tone={isCurrent ? 'accent' : 'secondary'}>
            {isCurrent ? 'Current' : 'Set as current'}
          </Text>
        </PressableScale>
        <IconButton
          icon={Trash}
          label={`Delete semester ${s.name}`}
          size={36}
          onPress={async () => {
            const ok = await confirm({
              title: `Delete ${s.name}?`,
              message: 'Courses in this semester are kept; they just lose the semester label.',
              confirmLabel: 'Delete semester',
              destructive: true,
            });
            if (ok) mutate(['semesters', 'courses'], () => semestersRepo.remove(db(), s.id)).catch(showError);
          }}
        />
      </View>
      <View style={[styles.dates, !twoColumns && styles.datesStack]}>
        <View style={styles.date}>
          <DateTimeField label="Starts" mode="date" value={s.startDate} onChange={(v) => setDates(v, s.endDate)} />
        </View>
        <View style={styles.date}>
          <DateTimeField label="Ends" mode="date" value={s.endDate} onChange={(v) => setDates(s.startDate, v)} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  chip: { minHeight: 36, paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'center' },
  dates: { flexDirection: 'row', gap: space[3] },
  datesStack: { flexDirection: 'column' },
  date: { flex: 1, minWidth: 0 },
});
