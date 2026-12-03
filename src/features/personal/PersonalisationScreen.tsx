import { useRouter } from 'expo-router';
import { Download, Eye, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  Button,
  Card,
  FieldLabel,
  IconButton,
  Screen,
  SectionHeader,
  SegmentedControl,
  Text,
} from '@/components/ui';
import { db } from '@/database/client';
import {
  OBSERVATION_KIND_LABELS,
  observationsRepo,
  type Observation,
  type ObservationSuggestion,
} from '@/database/repositories/observations';
import { fileDate, saveJsonFile } from '@/features/export/jsonFile';
import { Chip } from '@/features/practice/components';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { inferSuggestions, loadObservationStats } from './infer';
import {
  CHOICES,
  DOMAIN_LABELS,
  DOMAINS,
  loadPreferences,
  personalisationBlock,
  PREFERENCES_VERSION,
  savePreferences,
  type TutorPreferences,
} from './preferences';

async function load(now: number) {
  const [prefs, observations, decided, stats] = await Promise.all([
    loadPreferences(db()),
    observationsRepo.list(db()),
    observationsRepo.decidedKeys(db()),
    loadObservationStats(db(), now),
  ]);
  return { prefs, observations, suggestions: inferSuggestions(stats, decided) };
}

const ROWS: { key: keyof typeof CHOICES; label: string }[] = [
  { key: 'depth', label: 'Depth' },
  { key: 'rigor', label: 'Rigour' },
  { key: 'approach', label: 'Guided or direct' },
  { key: 'diagnostics', label: 'Check questions' },
  { key: 'examples', label: 'Examples' },
  { key: 'difficulty', label: 'Practice difficulty' },
  { key: 'hints', label: 'Hints' },
  { key: 'sessionMinutes', label: 'Practice set length' },
];

/**
 * Tutor preferences and the notes the tutor may use, all visible and
 * editable. The bottom of the screen shows the exact text the tutor gets.
 */
export function PersonalisationScreen() {
  const [now] = useState(() => Date.now());
  const { data } = useQuery(
    () => load(now),
    ['settings', 'observations', 'knowledge', 'sessions'],
    [now],
  );

  return (
    <Screen
      back
      title="Personalisation"
      subtitle="How the tutor works for you and what it is told. Stored on this device; nothing is guessed about you that you cannot see here."
    >
      {data ? (
        <Content
          prefs={data.prefs}
          observations={data.observations}
          suggestions={data.suggestions}
        />
      ) : null}
    </Screen>
  );
}

function Content({
  prefs,
  observations,
  suggestions,
}: {
  prefs: TutorPreferences;
  observations: Observation[];
  suggestions: ObservationSuggestion[];
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const set = <K extends keyof TutorPreferences>(key: K, value: TutorPreferences[K]) =>
    mutate(['settings'], () => savePreferences(db(), { ...prefs, [key]: value })).catch((e) =>
      showError(e, 'The preference could not be saved'),
    );
  const block = personalisationBlock(prefs, observations);

  const exportAll = async () => {
    try {
      const now = Date.now();
      const payload = {
        kind: 'emerald-personalisation',
        version: PREFERENCES_VERSION,
        exportedAt: new Date(now).toISOString(),
        preferences: prefs,
        observations,
      };
      await saveJsonFile(
        `emerald-personalisation-${fileDate(now)}.json`,
        JSON.stringify(payload, null, 2),
        'Export personalisation',
      );
    } catch (e) {
      showError(e, 'The export could not be created');
    }
  };
  const deleteAll = async () => {
    const ok = await confirm({
      title: 'Delete every observation?',
      message:
        'All notes are removed, and suggestions you dismissed may be offered again. Your preferences stay. This cannot be undone.',
      confirmLabel: 'Delete all',
      destructive: true,
    });
    if (ok) await mutate(['observations'], () => observationsRepo.clear(db()));
  };

  return (
    <View style={styles.page}>
      <View style={styles.section}>
        <SectionHeader title="How the tutor works" />
        <Card style={styles.prefs}>
          {ROWS.map(({ key, label }) => (
            <View key={key} style={styles.prefRow}>
              <FieldLabel label={label} />
              <SegmentedControl
                accessibilityLabel={label}
                value={prefs[key] as string | number}
                onChange={(v) => set(key, v as never)}
                options={(CHOICES[key] as readonly { value: string | number; label: string }[]).map(
                  (c) => ({ value: c.value, label: c.label }),
                )}
              />
            </View>
          ))}
          <View style={styles.prefRow}>
            <FieldLabel label="Tables and diagrams" />
            <SegmentedControl
              accessibilityLabel="Tables and diagrams"
              value={prefs.visuals ? 'on' : 'off'}
              onChange={(v) => set('visuals', v === 'on')}
              options={[
                { value: 'on', label: 'Where they help' },
                { value: 'off', label: 'Words and equations' },
              ]}
            />
          </View>
          <View style={styles.prefRow}>
            <FieldLabel
              label="Examples drawn from"
              hint="None chosen: whatever fits the question"
            />
            <View style={styles.chips}>
              {DOMAINS.map((d) => (
                <Chip
                  key={d}
                  label={DOMAIN_LABELS[d]}
                  selected={prefs.domains.includes(d)}
                  onPress={() =>
                    set(
                      'domains',
                      prefs.domains.includes(d)
                        ? prefs.domains.filter((x) => x !== d)
                        : DOMAINS.filter((x) => x === d || prefs.domains.includes(x)),
                    )
                  }
                />
              ))}
            </View>
          </View>
          <Text variant="caption" tone="muted">
            Guided modes such as Guide me and Why am I stuck? keep withholding answers whatever is
            chosen here.
          </Text>
        </Card>
      </View>

      <View style={styles.section}>
        <SectionHeader
          title="Notes about your learning"
          detail={String(observations.length)}
          action={
            <Button
              label="Add"
              icon={Plus}
              size="sm"
              onPress={() => router.push('/observation-form')}
            />
          }
        />
        <SegmentedControl
          accessibilityLabel="Share notes with the tutor"
          value={prefs.useObservations ? 'share' : 'private'}
          onChange={(v) => set('useObservations', v === 'share')}
          options={[
            { value: 'share', label: 'Tutor may use shared notes' },
            { value: 'private', label: 'Keep all notes private' },
          ]}
        />
        {observations.length ? (
          <Card style={{ gap: 0, paddingVertical: space[2] }}>
            {observations.map((o, i) => (
              <ObservationRow
                key={o.id}
                observation={o}
                first={i === 0}
                sharing={prefs.useObservations}
              />
            ))}
          </Card>
        ) : (
          <Text variant="small" tone="secondary">
            Plain statements such as what you find hard, how you like to study or what you are
            aiming for. Write your own or keep one of the suggestions below.
          </Text>
        )}
        <View style={styles.actions}>
          <Button
            label="Export as JSON"
            icon={Download}
            variant="ghost"
            size="sm"
            onPress={exportAll}
          />
          {observations.length ? (
            <Button
              label="Delete all"
              icon={Trash2}
              variant="ghost"
              size="sm"
              onPress={deleteAll}
            />
          ) : null}
        </View>
      </View>

      <View style={styles.section}>
        <SectionHeader title="Suggested from your records" detail={String(suggestions.length)} />
        {suggestions.length ? (
          suggestions.map((s) => <SuggestionRow key={s.sourceKey} suggestion={s} />)
        ) : (
          <Text variant="small" tone="secondary">
            Nothing to suggest yet. Patterns appear here once there is enough evidence: concepts
            with four or more attempts, mistakes of one type logged three times, ten or more
            attempts with hints or confidence ratings, five hours of timed study.
          </Text>
        )}
      </View>

      <View style={styles.section}>
        <SectionHeader title="What the tutor receives" />
        <View
          style={[styles.preview, { backgroundColor: colors.raised, borderColor: colors.hairline }]}
        >
          <Text variant="mono" tone={block ? 'secondary' : 'muted'} selectable>
            {block ?? 'Nothing extra: default preferences and no shared notes.'}
          </Text>
        </View>
        <Text variant="caption" tone="muted">
          Added after the tutor&apos;s own rules for every conversation and audio question. Shown
          here as a conversation with no course receives it; notes linked to a course are added
          only in that course&apos;s conversations.
        </Text>
      </View>
    </View>
  );
}

function ObservationRow({
  observation: o,
  first,
  sharing,
}: {
  observation: Observation;
  first: boolean;
  sharing: boolean;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const shared = o.shareWithTutor && sharing;
  return (
    <View
      style={[
        styles.obs,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
      ]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="caption" tone="muted">
          {`${OBSERVATION_KIND_LABELS[o.kind]} · ${o.origin === 'records' ? 'kept from your records' : 'written by you'}${o.shareWithTutor ? '' : ' · private'}`}
        </Text>
        <Text variant="body">{o.statement}</Text>
        {o.evidence ? (
          <Text variant="small" tone="secondary">
            {o.evidence}
          </Text>
        ) : null}
      </View>
      <IconButton
        icon={shared ? Eye : EyeOff}
        label={o.shareWithTutor ? 'Stop sharing with the tutor' : 'Share with the tutor'}
        onPress={() =>
          mutate(['observations'], () =>
            observationsRepo.setShared(db(), o.id, !o.shareWithTutor),
          ).catch((e) => showError(e, 'Could not change sharing'))
        }
      />
      <IconButton
        icon={Pencil}
        label="Edit"
        onPress={() => router.push({ pathname: '/observation-form', params: { id: o.id } })}
      />
    </View>
  );
}

function SuggestionRow({ suggestion: s }: { suggestion: ObservationSuggestion }) {
  const [busy, setBusy] = useState(false);
  const act = async (keep: boolean) => {
    setBusy(true);
    try {
      await mutate(
        ['observations'],
        async () =>
          void (keep
            ? await observationsRepo.keep(db(), s)
            : await observationsRepo.dismiss(db(), s)),
      );
      if (keep) showToast({ message: 'Kept. You can reword or hide it any time' });
    } catch (e) {
      showError(e, 'The suggestion could not be saved');
      setBusy(false);
    }
  };
  return (
    <Card style={styles.suggestion}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="caption" tone="muted">
          {OBSERVATION_KIND_LABELS[s.kind]}
        </Text>
        <Text variant="body">{s.statement}</Text>
        <Text variant="small" tone="secondary">
          {s.evidence}
        </Text>
      </View>
      <View style={styles.suggestionActions}>
        <Button
          label="Dismiss"
          variant="ghost"
          size="sm"
          disabled={busy}
          onPress={() => act(false)}
        />
        <Button label="Keep" size="sm" disabled={busy} onPress={() => act(true)} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  page: { maxWidth: 820, width: '100%', alignSelf: 'flex-start', gap: space[6] },
  section: { gap: space[3] },
  prefs: { gap: space[4] },
  prefRow: { gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  obs: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[3] },
  actions: { flexDirection: 'row', gap: space[2] },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: space[3], flexWrap: 'wrap' },
  suggestionActions: { flexDirection: 'row', gap: space[2] },
  preview: { padding: space[4], borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
});
