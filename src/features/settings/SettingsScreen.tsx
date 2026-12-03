import Constants from 'expo-constants';
import { useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import {
  Button,
  Card,
  Divider,
  PressableScale,
  Screen,
  SectionHeader,
  SegmentedControl,
  Text,
  TextField,
} from '@/components/ui';
import { INK_COLORS, PAPER_TEMPLATES, WIDTH_PRESETS } from '@/features/ink/types';
import { useInkSettings, type PenButtonAction } from '@/stores/inkSettingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { BackupSection } from '@/features/backup/BackupSection';
import { RemindersSection } from '@/features/calendar/RemindersSection';
import { SourcesSection } from '@/features/sources/SourcesSection';

import { AiSection } from './AiSection';
import { SemestersSection } from './SemestersSection';
import { db } from '@/database/client';
import { LATEST_SCHEMA_VERSION, getSchemaVersion } from '@/database/migrations';
import { libraryRepo } from '@/database/repositories/library';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { showError } from '@/stores/overlayStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { radius, space } from '@/theme/tokens';
import { ACCENTS } from '@/theme/colors';
import { PAPER_TONES } from '@/features/ink/paper';
import type { AccentId, PaperTone, StartScreen, ThemePreference } from '@/types/models';
import { formatDuration } from '@/utils/date';

export function SettingsScreen() {
  const { twoColumns } = useLayout();
  return (
    <Screen title="Settings">
      <View style={[styles.columns, !twoColumns && styles.stack]}>
        <View style={[styles.col, { gap: space[6] }]}>
          <ProfileSection />
          <AppearanceSection />
          <GoalsSection />
          <AiSection />
          <SourcesSection />
        </View>
        <View style={[styles.col, { gap: space[6] }]}>
          <InkSection />
          <RemindersSection />
          <SemestersSection />
          <DataSection />
          <BackupSection />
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
      placeholder="Used for the Home greeting"
      returnKeyType="done"
      autoComplete="name"
    />
  );
}

function AppearanceSection() {
  const { colors } = useTheme();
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
        <Row label="Accent" detail="Buttons, selection and key figures">
          <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel="Accent colour">
            {(Object.keys(ACCENTS) as AccentId[]).map((id) => (
              <PressableScale
                key={id}
                accessibilityRole="radio"
                accessibilityLabel={ACCENTS[id].label}
                accessibilityState={{ selected: settings.accent === id }}
                onPress={() => update('accent', id).catch(showError)}
                hitSlop={6}
                style={[styles.swatchRing, { borderColor: settings.accent === id ? colors.text : 'transparent' }]}
              >
                <View style={[styles.swatch, { backgroundColor: colors.scheme === 'dark' ? ACCENTS[id].dark : ACCENTS[id].light }]} />
              </PressableScale>
            ))}
          </View>
        </Row>
        <Row label="Open on" detail="The screen Emerald shows when it starts">
          <View style={{ width: 220 }}>
            <SegmentedControl<StartScreen>
              accessibilityLabel="Open on"
              value={settings.startScreen}
              onChange={(v) => update('startScreen', v).catch(showError)}
              options={[
                { value: 'home', label: 'Home' },
                { value: 'notes', label: 'Notes' },
              ]}
            />
          </View>
        </Row>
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
      <Row label="Weekly goal" detail="Shown in Analytics against your weekly study time">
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

function InkSection() {
  const paperTone = useSettingsStore((s) => s.settings.paperTone);
  const updateSetting = useSettingsStore((s) => s.update);
  const { colors } = useTheme();
  const ink = useInkSettings();
  return (
    <Card>
      <SectionHeader title="Notebooks and pen" />
      <View style={{ gap: space[2] }}>
        <Text variant="label" tone="secondary">
          Paper for new notebooks
        </Text>
        <View style={styles.chips}>
          {PAPER_TEMPLATES.map((p) => (
            <PressableScale
              key={p.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: ink.defaultPaper === p.id }}
              accessibilityLabel={p.label}
              onPress={() => ink.set({ defaultPaper: p.id })}
              style={[
                styles.chip,
                {
                  backgroundColor: ink.defaultPaper === p.id ? colors.accentSoft : colors.raised,
                  borderColor: ink.defaultPaper === p.id ? colors.accent : colors.hairline,
                },
              ]}
            >
              <Text variant="label" tone={ink.defaultPaper === p.id ? 'accent' : 'secondary'}>
                {p.label}
              </Text>
            </PressableScale>
          ))}
        </View>
      </View>
      <Divider />
      <Row label="Paper colour" detail={`${PAPER_TONES[paperTone].label}. All notebook pages, separate from the app theme`}>
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Paper colour">
          {(Object.keys(PAPER_TONES) as PaperTone[]).map((t) => (
            <PressableScale
              key={t}
              accessibilityRole="radio"
              accessibilityLabel={`${PAPER_TONES[t].label} paper`}
              accessibilityState={{ selected: paperTone === t }}
              onPress={() => updateSetting('paperTone', t).catch(showError)}
              hitSlop={4}
              style={[styles.swatchRing, { borderColor: paperTone === t ? colors.text : 'transparent' }]}
            >
              <View style={[styles.swatch, { backgroundColor: PAPER_TONES[t].paper, borderWidth: StyleSheet.hairlineWidth, borderColor: PAPER_TONES[t].major }]} />
            </PressableScale>
          ))}
        </View>
      </Row>
      <Divider />
      <Row label="Pen colour">
        <View style={styles.chips}>
          {INK_COLORS.map((c) => (
            <PressableScale
              key={c.id}
              accessibilityRole="radio"
              accessibilityLabel={c.label}
              accessibilityState={{ selected: ink.colors.pen === c.value }}
              onPress={() => ink.setColor('pen', c.value)}
              hitSlop={4}
              style={[styles.swatchRing, { borderColor: ink.colors.pen === c.value ? colors.text : 'transparent' }]}
            >
              <View style={[styles.swatch, { backgroundColor: c.value }]} />
            </PressableScale>
          ))}
        </View>
      </Row>
      <Row label="Pen width">
        <View style={{ width: 300 }}>
          <SegmentedControl<number>
            accessibilityLabel="Pen width"
            value={WIDTH_PRESETS.pen.reduce((best, w) => (Math.abs(w - ink.widths.pen) < Math.abs(best - ink.widths.pen) ? w : best))}
            onChange={(w) => ink.setWidth('pen', w)}
            options={WIDTH_PRESETS.pen.map((w, i) => ({ value: w, label: ['Fine', 'Medium', 'Bold', 'Marker'][i] ?? String(w) }))}
          />
        </View>
      </Row>
      <Divider />
      <Row
        label="Draw with finger"
        detail={ink.fingerDrawing ? 'One finger writes, two fingers scroll' : 'Only the S Pen writes; fingers scroll and zoom'}
      >
        <View style={{ width: 160 }}>
          <SegmentedControl<'off' | 'on'>
            accessibilityLabel="Draw with finger"
            value={ink.fingerDrawing ? 'on' : 'off'}
            onChange={(v) => ink.set({ fingerDrawing: v === 'on' })}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'on', label: 'On' },
            ]}
          />
        </View>
      </Row>
      <Divider />
      <Row label="S Pen side button" detail="Hold it while writing to erase. Stroke removes whole strokes, Partial only what the circle touches">
        <View style={{ width: 260 }}>
          <SegmentedControl<PenButtonAction>
            accessibilityLabel="S Pen side button"
            value={ink.penButton}
            onChange={(v) => ink.set({ penButton: v })}
            options={[
              { value: 'eraser', label: 'Stroke' },
              { value: 'partialEraser', label: 'Partial' },
              { value: 'off', label: 'Off' },
            ]}
          />
        </View>
      </Row>
      <Divider />
      <Row label="Scribble to erase" detail="Scribbling back and forth over writing erases it">
        <OnOff label="Scribble to erase" value={ink.scribbleErase} onChange={(v) => ink.set({ scribbleErase: v })} />
      </Row>
      <Divider />
      <Row
        label="Hold to straighten"
        detail="Pause at the end of a stroke to turn it into a straight line, rectangle, triangle or ellipse"
      >
        <OnOff label="Hold to straighten" value={ink.shapeHold} onChange={(v) => ink.set({ shapeHold: v })} />
      </Row>
    </Card>
  );
}

function OnOff({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ width: 160 }}>
      <SegmentedControl<'off' | 'on'>
        accessibilityLabel={label}
        value={value ? 'on' : 'off'}
        onChange={(v) => onChange(v === 'on')}
        options={[
          { value: 'off', label: 'Off' },
          { value: 'on', label: 'On' },
        ]}
      />
    </View>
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
        Everything is stored on this device in a local SQLite database. AI features send only the material you
        select, and only to the AI server set up above.
      </Text>
      <View style={{ marginTop: space[4], marginBottom: space[3], gap: space[1] }}>
        <Text variant="mono" tone="muted">
          Schema v{data?.version ?? '–'} (app supports v{LATEST_SCHEMA_VERSION})
        </Text>
      </View>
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
  swatches: { flexDirection: 'row', gap: space[2] },
  columns: { flexDirection: 'row', gap: space[6], alignItems: 'flex-start' },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  col: { flex: 1, minWidth: 0, alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56, paddingVertical: space[2], flexWrap: 'wrap' },
  rowControl: { flexShrink: 0 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { minHeight: 36, paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'center' },
  swatchRing: { padding: 2, borderRadius: 14, borderWidth: 2 },
  swatch: { width: 22, height: 22, borderRadius: 11 },
});
