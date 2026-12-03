import { Platform, StyleSheet, View } from 'react-native';

import { Card, Divider, SectionHeader, SegmentedControl, Text } from '@/components/ui';
import { useReminderPrefs } from '@/services/reminders';
import { showError } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';

type Lead = 'off' | '60' | '180' | '1440' | '2880';

const toLead = (v: number | null): Lead => (v == null ? 'off' : (['60', '180', '1440', '2880'] as const).find((x) => Number(x) === v) ?? '1440');
const fromLead = (v: Lead) => (v === 'off' ? null : Number(v));

const LEAD_OPTIONS = [
  { value: 'off' as const, label: 'Off' },
  { value: '60' as const, label: '1 h' },
  { value: '180' as const, label: '3 h' },
  { value: '1440' as const, label: '1 day' },
  { value: '2880' as const, label: '2 days' },
];

/** Settings card for deadline, exam and event reminders (local notifications). */
export function RemindersSection() {
  const prefs = useReminderPrefs();
  const save = (patch: Parameters<typeof prefs.save>[0]) => prefs.save(patch).catch(showError);
  return (
    <Card>
      <SectionHeader title="Reminders" />
      <Text variant="small" tone="secondary">
        {Platform.OS === 'web'
          ? 'Reminders are local notifications on the tablet; the browser preview does not send them.'
          : 'Local notifications on this device. The next two weeks are planned each time Emerald opens or something changes.'}
      </Text>
      <View style={styles.row}>
        <Text variant="body" style={{ flex: 1 }}>
          Assignment deadlines
        </Text>
        <View style={styles.control}>
          <SegmentedControl<Lead> accessibilityLabel="Remind before assignment deadlines" value={toLead(prefs.deadlineLead)} onChange={(v) => save({ deadlineLead: fromLead(v) })} options={LEAD_OPTIONS} />
        </View>
      </View>
      <Divider />
      <View style={styles.row}>
        <Text variant="body" style={{ flex: 1 }}>
          Exams
        </Text>
        <View style={styles.control}>
          <SegmentedControl<Lead> accessibilityLabel="Remind before exams" value={toLead(prefs.examLead)} onChange={(v) => save({ examLead: fromLead(v) })} options={LEAD_OPTIONS} />
        </View>
      </View>
      <Divider />
      <View style={styles.row}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="body">Calendar events</Text>
          <Text variant="small" tone="secondary">
            Each event has its own reminder time
          </Text>
        </View>
        <View style={{ width: 160 }}>
          <SegmentedControl<'off' | 'on'>
            accessibilityLabel="Event reminders"
            value={prefs.events ? 'on' : 'off'}
            onChange={(v) => save({ events: v === 'on' })}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'on', label: 'On' },
            ]}
          />
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56, paddingVertical: space[2], flexWrap: 'wrap' },
  control: { width: 300 },
});
