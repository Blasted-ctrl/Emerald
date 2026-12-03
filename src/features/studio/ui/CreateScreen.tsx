import { useRouter } from 'expo-router';
import { FolderOpen, Network, Settings, Sparkles, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button, Card, FieldLabel, IconButton, Screen, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { settingsRepo } from '@/database/repositories/settings';
import { MaterialNotice, MaterialPicker } from '@/features/material/MaterialPicker';
import { useQuery } from '@/hooks/useQuery';
import { isAbort } from '@/services/ai/client';
import { useAiConfigured } from '@/services/ai/connection';
import type { MaterialItem } from '@/services/ai/material';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { layout, radius, space } from '@/theme/tokens';

import { storableSources } from '../cache';
import { findCached, generate, type StudioRequest } from '../generate';
import { isStudioKind, kindInfo, KINDS, STUDIO_GROUPS, type StudioKind } from '../kinds';
import { STUDIO_PROMPT_VERSION } from '../prompts';
import {
  AUDIO_STYLE_OPTIONS,
  DEFAULT_SETTINGS,
  DIFFICULTY_OPTIONS,
  EMPHASIS_OPTIONS,
  LENGTH_OPTIONS,
  MAX_PRIOR_KNOWLEDGE,
  MAX_TOPIC,
  normalizeSettings,
  RIGOR_OPTIONS,
  type StudioSettings,
} from '../settings';
import { Chip, KIND_ICONS } from './parts';

const DEFAULTS_KEY = 'studio.defaults';

export function CreateScreen({ kind: initialKind, conceptId: initialConcept, courseId: initialCourse, topic: initialTopic }: { kind?: string; conceptId?: string; courseId?: string; topic?: string }) {
  const router = useRouter();
  const { colors } = useTheme();
  const configured = useAiConfigured();
  const [kind, setKind] = useState<StudioKind>(isStudioKind(initialKind) ? initialKind : 'guide');
  const [topic, setTopic] = useState(initialTopic ?? '');
  const [material, setMaterial] = useState<MaterialItem[]>([]);
  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_SETTINGS);
  const [conceptId, setConceptId] = useState<string | null>(initialConcept ?? null);
  const [progress, setProgress] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  // The settings used last time are the starting point.
  useEffect(() => {
    let cancelled = false;
    settingsRepo
      .getRaw<unknown>(db(), DEFAULTS_KEY)
      .then((stored) => {
        if (!cancelled && stored) setSettings(normalizeSettings(stored));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const { data: concept } = useQuery(() => (conceptId ? knowledgeRepo.getConcept(db(), conceptId) : Promise.resolve(null)), ['knowledge'], [conceptId]);
  const courseId = initialCourse ?? concept?.courseId ?? null;
  const { data: course } = useQuery(() => (courseId ? coursesRepo.get(db(), courseId) : Promise.resolve(null)), ['courses'], [courseId]);

  const sources = storableSources(material);
  const effectiveTopic = topic.trim() || concept?.name || '';
  const request: StudioRequest = { kind, topic: effectiveTopic, settings, sources, conceptId: concept?.id ?? null, courseId, courseName: course?.name ?? null };
  const requestKey = JSON.stringify([kind, effectiveTopic, settings, sources, concept?.id ?? null]);
  // An existing output with exactly these inputs opens instead of calling the AI again.
  const { data: cached } = useQuery(
    () => (sources.length || effectiveTopic ? findCached(request) : Promise.resolve(null)),
    ['studio', 'notebooks'],
    [requestKey],
  );

  const info = kindInfo(kind);
  const running = progress != null;
  const hasInput = sources.length > 0 || topic.trim().length > 0 || !!concept;
  const canGenerate = configured && !running && hasInput;
  const set = <K extends keyof StudioSettings>(key: K, value: StudioSettings[K]) => setSettings((s) => ({ ...s, [key]: value }));

  const run = async () => {
    if (!canGenerate) return;
    const abort = new AbortController();
    controller.current = abort;
    setProgress('Starting');
    settingsRepo.setRaw(db(), DEFAULTS_KEY, settings).catch(() => undefined);
    try {
      const id = await generate(request, { signal: abort.signal, onProgress: setProgress });
      if (abort.signal.aborted) return;
      router.replace({ pathname: '/tutor/studio/[id]', params: { id } });
    } catch (e) {
      if (!isAbort(e) && !abort.signal.aborted) showError(e, `The ${info.label.toLowerCase()} could not be made`);
    } finally {
      if (controller.current === abort) controller.current = null;
      setProgress(null);
    }
  };

  return (
    <Screen back title="Make something" subtitle="Choose what to make and what it should be made from.">
      <View style={styles.column}>
        {!configured ? (
          <Card>
            <View style={styles.notice}>
              <Settings size={18} color={colors.textSecondary} strokeWidth={1.75} />
              <View style={{ flex: 1, gap: space[1] }}>
                <Text variant="bodyMedium">Connect the AI server to make new items</Text>
                <Text variant="small" tone="secondary">
                  Studio writes with your own Emerald AI server. Add its address and access token in Settings. Saved items in the Studio still open without it.
                </Text>
              </View>
              <Button label="Settings" size="sm" onPress={() => router.push('/settings')} />
            </View>
          </Card>
        ) : null}

        <Card style={{ gap: space[5] }}>
          {STUDIO_GROUPS.map((g) => (
            <View key={g.id} style={{ gap: space[2] }}>
              <FieldLabel label={g.label} hint={g.hint} />
              <View style={styles.chips}>
                {KINDS.filter((k) => k.group === g.id).map((k) => (
                  <Chip key={k.kind} label={k.label} icon={KIND_ICONS[k.kind]} selected={k.kind === kind} onPress={() => setKind(k.kind)} />
                ))}
              </View>
            </View>
          ))}
          <Text variant="small" tone="secondary">
            {info.hint}.
          </Text>
        </Card>

        <Card style={{ gap: space[5] }}>
          {concept ? (
            <View style={[styles.conceptRow, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
              <Network size={16} color={colors.textSecondary} strokeWidth={1.75} />
              <Text variant="small" style={{ flex: 1 }}>
                For the concept {concept.name}
              </Text>
              <IconButton icon={X} label="Do not link a concept" size={32} onPress={() => setConceptId(null)} />
            </View>
          ) : null}
          <TextField
            label="Topic"
            value={topic}
            onChangeText={(t) => setTopic(t.slice(0, MAX_TOPIC))}
            placeholder={concept ? `Optional; defaults to ${concept.name}` : info.placeholder}
            helper={sources.length ? 'Optional with material: narrows what it covers.' : 'Without material, it is written from general knowledge of this topic.'}
            multiline
          />
          <View style={{ gap: space[2] }}>
            <FieldLabel label="Material" hint="PDF pages and notebook pages; cited by page" />
            <MaterialPicker value={material} onChange={setMaterial} courseId={courseId} allowPhotos={false} />
          </View>
        </Card>

        <Card style={{ gap: space[4] }}>
          {kind === 'audio' ? (
            <View style={{ gap: space[2] }}>
              <FieldLabel label="Format" hint={AUDIO_STYLE_OPTIONS.find((o) => o.value === settings.audioStyle)?.hint} />
              <View style={styles.chips}>
                {AUDIO_STYLE_OPTIONS.map((o) => (
                  <Chip key={o.value} label={o.label} selected={settings.audioStyle === o.value} onPress={() => set('audioStyle', o.value)} />
                ))}
              </View>
            </View>
          ) : null}
          <View style={{ gap: space[2] }}>
            <FieldLabel label="Level" />
            <SegmentedControl options={DIFFICULTY_OPTIONS} value={settings.difficulty} onChange={(v) => set('difficulty', v)} accessibilityLabel="Level" />
          </View>
          <View style={{ gap: space[2] }}>
            <FieldLabel label="Length" />
            <SegmentedControl options={LENGTH_OPTIONS} value={settings.length} onChange={(v) => set('length', v)} accessibilityLabel="Length" />
          </View>
          <View style={{ gap: space[2] }}>
            <FieldLabel label="Emphasis" />
            <SegmentedControl options={EMPHASIS_OPTIONS} value={settings.emphasis} onChange={(v) => set('emphasis', v)} accessibilityLabel="Emphasis" />
          </View>
          <View style={{ gap: space[2] }}>
            <FieldLabel label="Rigor" />
            <SegmentedControl options={RIGOR_OPTIONS} value={settings.rigor} onChange={(v) => set('rigor', v)} accessibilityLabel="Rigor" />
          </View>
          <TextField
            label="What you already know"
            value={settings.priorKnowledge}
            onChangeText={(t) => set('priorKnowledge', t.slice(0, MAX_PRIOR_KNOWLEDGE))}
            placeholder="Optional, e.g. comfortable with derivatives, new to Laplace transforms"
            multiline
          />
        </Card>

        {sources.length ? <MaterialNotice items={material} /> : null}

        {cached ? (
          <View style={[styles.cached, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
            <FolderOpen size={16} color={colors.textSecondary} strokeWidth={1.75} />
            <Text variant="small" tone="secondary" style={{ flex: 1 }}>
              You made this already on {new Date(cached.generatedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}
              {cached.promptVersion !== STUDIO_PROMPT_VERSION ? ', with older instructions' : ''}. Opening it costs nothing.
            </Text>
            <Button label="Open saved" size="sm" onPress={() => router.replace({ pathname: '/tutor/studio/[id]', params: { id: cached.id } })} />
          </View>
        ) : null}

        <View style={styles.footer}>
          {running ? (
            <View style={styles.progress} accessibilityLiveRegion="polite">
              <ActivityIndicator size="small" color={colors.primary} />
              <Text variant="small" tone="secondary" numberOfLines={1} style={{ flexShrink: 1 }}>
                {progress}
              </Text>
            </View>
          ) : (
            <Text variant="caption" tone="muted" style={{ flex: 1 }}>
              {hasInput ? 'Checked before it is saved; cited pages must be pages you sent.' : 'Add material or a topic to begin.'}
            </Text>
          )}
          {running ? <Button label="Stop" variant="ghost" onPress={() => controller.current?.abort()} /> : null}
          <Button label={cached ? 'Make a new one' : `Make ${info.label.toLowerCase()}`} icon={Sparkles} variant={cached ? 'secondary' : 'primary'} disabled={!canGenerate} loading={running} onPress={run} />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  column: { width: '100%', maxWidth: layout.formMaxWidth + 200, alignSelf: 'flex-start', gap: space[4] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  conceptRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, paddingLeft: space[3] },
  cached: { flexDirection: 'row', alignItems: 'center', gap: space[3], borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[3] },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  progress: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2], minWidth: 160 },
});
