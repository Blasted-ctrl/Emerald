import Constants from 'expo-constants';
import { Trash } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { Button, Card, Divider, IconButton, Screen, SectionHeader, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { LATEST_SCHEMA_VERSION, getSchemaVersion } from '@/database/migrations';
import { libraryRepo } from '@/database/repositories/library';
import { semestersRepo } from '@/database/repositories/semesters';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError } from '@/stores/overlayStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { space } from '@/theme/tokens';
import type { ThemePreference } from '@/types/models';
import { formatDuration } from '@/utils/date';

export function SettingsScreen() {
  const { isTablet } = useLayout();
  return (
    <Screen title="Settings">
      <View style={[styles.columns, !isTablet && styles.stack]}>
        <View style={[styles.col, { gap: space[6] }]}>
          <ProfileSection />
          <AppearanceSection />
          <GoalsSection />
        </View>
        <View style={[styles.col, { gap: space[6] }]}>
          <SemestersSection />
          <DataSection />
          <AboutSection />
        </View>
      </View>
    </Screen>
  );
}

function Row({ label, detail, children }: { label: string; detail?: string; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="body">{label}</Text>
        {detail ? (
          <Text variant="small" tone="secondary">
            {detail}
          </Text>
        ) : null}
      </View>
      <View style={styles.rowControl}>{children}</View>
    </View>
  );
}

function ProfileSection() {
  const name = useSettingsStore((s) => s.settings.displayName);
  return (
    <Card>
      <SectionHeader title="Profile" />
      {/* Remounts when the stored name changes, so the draft never goes stale. */}
      <NameField key={name} name={name} />
    </Card>
  );
}

function NameField({ name }: { name: string }) {
  const update = useSettingsStore((s) => s.update);
  const [draft, setDraft] = useState(name);
  const commit = () => {
    if (draft.trim() !== name) update('displayName', draft.trim()).catch(showError);
  };
  return (
    <TextField
      label="Your name"
      value={draft}
      onChangeText={setDraft}
      onBlur={commit}
      onSubmitEditing={commit}
      placeholder="Used for the Overview greeting"
      returnKeyType="done"
      autoComplete="name"
    />
  );
}

function AppearanceSection() {
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  return (
    <Card>
      <SectionHeader title="Appearance" />
      <View style={{ gap: space[4] }}>
        <SegmentedControl<ThemePreference>
          accessibilityLabel="Theme"
          value={settings.themePreference}
          onChange={(v) => update('themePreference', v).catch(showError)}
          options={[
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
        <Row label="Week starts on">
          <View style={{ width: 220 }}>
          <SegmentedControl<0 | 1>
            accessibilityLabel="Week starts on"
            value={settings.weekStartsOn}
            onChange={(v) => update('weekStartsOn', v).catch(showError)}
            options={[
              { value: 1, label: 'Monday' },
              { value: 0, label: 'Sunday' },
            ]}
          />
          </View>
        </Row>
      </View>
    </Card>
  );
}

function MinutesControl({ value, step, min, max, onChange, label }: { value: number; step: number; min: number; max: number; onChange: (v: number) => void; label: string }) {
  return (
    <View style={styles.stepper}>
      <Button label="−" size="sm" onPress={() => onChange(Math.max(min, value - step))} accessibilityHint={`Decrease ${label}`} />
      <Text variant="bodyMedium" tabular align="center" style={{ minWidth: 72 }}>
        {formatDuration(value * 60)}
      </Text>
      <Button label="+" size="sm" onPress={() => onChange(Math.min(max, value + step))} accessibilityHint={`Increase ${label}`} />
    </View>
  );
}

function GoalsSection() {
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  return (
    <Card>
      <SectionHeader title="Study goals" />
      <Row label="Daily goal" detail="Shown on Overview and the weekly chart">
        <MinutesControl label="daily goal" value={settings.dailyGoalMinutes} step={15} min={15} max={16 * 60} onChange={(v) => update('dailyGoalMinutes', v).catch(showError)} />
      </Row>
      <Divider />
      <Row label="Weekly goal" detail="Used by Analytics in Phase 5">
        <MinutesControl label="weekly goal" value={settings.weeklyGoalMinutes} step={60} min={60} max={100 * 60} onChange={(v) => update('weeklyGoalMinutes', v).catch(showError)} />
      </Row>
      <Divider />
      <Row label="Focus blocks before a long break">
        <View style={styles.stepper}>
          <Button
            label="−"
            size="sm"
            onPress={() => update('focus', { ...settings.focus, cyclesBeforeLongBreak: Math.max(1, settings.focus.cyclesBeforeLongBreak - 1) }).catch(showError)}
            accessibilityHint="Fewer blocks before a long break"
          />
          <Text variant="bodyMedium" tabular align="center" style={{ minWidth: 48 }}>
            {settings.focus.cyclesBeforeLongBreak}
          </Text>
          <Button
            label="+"
            size="sm"
            onPress={() => update('focus', { ...settings.focus, cyclesBeforeLongBreak: Math.min(8, settings.focus.cyclesBeforeLongBreak + 1) }).catch(showError)}
            accessibilityHint="More blocks before a long break"
          />
        </View>
      </Row>
    </Card>
  );
}

function SemestersSection() {
  const { data } = useQuery(() => semestersRepo.list(db()), ['semesters']);
  return (
    <Card>
      <SectionHeader title="Semesters" detail={data?.length ? String(data.length) : undefined} />
      {data?.length ? (
        data.map((s, i) => (
          <View key={s.id}>
            {i > 0 ? <Divider /> : null}
            <View style={styles.row}>
              <Text variant="body" style={{ flex: 1 }}>
                {s.name}
              </Text>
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
          </View>
        ))
      ) : (
        <Text variant="small" tone="muted">
          Semesters are created when you type one into a course.
        </Text>
      )}
    </Card>
  );
}

function DataSection() {
  const { data } = useQuery(
    async () => ({ version: await getSchemaVersion(db()), counts: await libraryRepo.counts(db()) }),
    ['courses', 'notebooks', 'documents', 'flashcards', 'practice', 'conversations'],
  );
  return (
    <Card>
      <SectionHeader title="Data" />
      <Text variant="small" tone="secondary">
        Everything is stored on this device in a local SQLite database. Nothing is sent anywhere. AI features in
        Phase 3 will only send material you explicitly select.
      </Text>
      <View style={{ marginTop: space[4], marginBottom: space[3], gap: space[1] }}>
        <Text variant="mono" tone="muted">
          Schema v{data?.version ?? '–'} (app supports v{LATEST_SCHEMA_VERSION})
        </Text>
      </View>
      <Divider />
      <Row label="Backup and restore" detail="Full export of the database, notebooks and PDFs arrives in Phase 5">
        <Text variant="small" tone="muted">
          Not built yet
        </Text>
      </Row>
    </Card>
  );
}

function AboutSection() {
  const version = Constants.expoConfig?.version ?? 'dev';
  return (
    <Card>
      <SectionHeader title="About" />
      <Text variant="body">Emerald {version}</Text>
      <Text variant="small" tone="secondary" style={{ marginTop: space[1] }}>
        A private study workspace. {Platform.OS === 'web' ? 'Running in a browser preview.' : `Running on ${Platform.OS}.`}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', gap: space[6], alignItems: 'flex-start' },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  col: { flex: 1, minWidth: 0, alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56, paddingVertical: space[2], flexWrap: 'wrap' },
  rowControl: { flexShrink: 0 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
