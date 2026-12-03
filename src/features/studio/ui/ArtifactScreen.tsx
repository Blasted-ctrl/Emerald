import { useRouter } from 'expo-router';
import { FileWarning, RefreshCw, Trash, Undo2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button, EmptyState, IconButton, Screen, Text } from '@/components/ui';
import { db } from '@/database/client';
import { studioRepo } from '@/database/repositories/studio';
import { useQuery } from '@/hooks/useQuery';
import { isAbort } from '@/services/ai/client';
import { useAiConfigured } from '@/services/ai/connection';
import { summarize } from '@/services/ai/material';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import type { StudioContent } from '../content';
import { generate } from '../generate';
import { kindInfo } from '../kinds';
import { loadArtifact, type LoadedArtifact } from '../queries';
import { describeSettings } from '../settings';
import { AudioView } from './AudioView';
import { DnaView } from './DnaView';
import { ReverseView, TranslatorView, WhatIfView } from './ExploreViews';
import { ProjectView } from './ProjectView';
import { ComparisonView, FaqView, FormulaSheetView, GlossaryView, GuideView, MindMapView } from './ReadViews';

/** The body of an output, by kind: also used in the split view beside notes. */
export function ArtifactBody({ loaded, content }: { loaded: LoadedArtifact; content: StudioContent }) {
  const { record } = loaded;
  // Remount when the content is regenerated, so progress starts fresh.
  const key = `${record.id}:${record.generatedAt}`;
  const common = { artifactId: record.id, stored: record.state };
  switch (content.kind) {
    case 'guide':
      return <GuideView key={key} data={content.data} />;
    case 'formula_sheet':
      return <FormulaSheetView key={key} data={content.data} />;
    case 'glossary':
      return <GlossaryView key={key} data={content.data} />;
    case 'faq':
      return <FaqView key={key} data={content.data} />;
    case 'mind_map':
      return <MindMapView key={key} data={content.data} />;
    case 'comparison':
      return <ComparisonView key={key} data={content.data} />;
    case 'audio':
      return <AudioView key={key} {...common} data={content.data} sources={record.sources} courseName={record.courseName} />;
    case 'translator':
      return <TranslatorView key={key} {...common} data={content.data} />;
    case 'project':
      return <ProjectView key={key} {...common} data={content.data} />;
    case 'reverse':
      return <ReverseView key={key} {...common} data={content.data} />;
    case 'what_if':
      return <WhatIfView key={key} {...common} data={content.data} />;
    case 'dna':
      return <DnaView key={key} {...common} data={content.data} courseId={record.courseId} />;
  }
}

export function ArtifactScreen({ id }: { id: string }) {
  const router = useRouter();
  const { colors } = useTheme();
  const configured = useAiConfigured();
  // Progress writes do not touch the 'studio' table version, so typing does not reload this.
  const { data: loaded, loading } = useQuery(() => loadArtifact(id), ['studio', 'notebooks', 'documents'], [id]);
  const [progress, setProgress] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  if (!loaded) {
    return (
      <Screen title="Studio" back>
        {!loading ? <EmptyState icon={FileWarning} title="This item no longer exists" /> : <ActivityIndicator color={colors.primary} />}
      </Screen>
    );
  }
  const { record, content, freshness } = loaded;
  const info = kindInfo(record.kind);
  const running = progress != null;

  const regenerate = async () => {
    if (!configured) {
      showToast({ message: 'Connect the AI server in Settings to regenerate. This version stays as it is.' });
      return;
    }
    const ok = await confirm({
      title: `Regenerate this ${info.label.toLowerCase()}?`,
      message: 'A new version replaces this one, using the same topic, settings and sources (and the current version of any notebook pages). Your progress on it starts over. You can undo once.',
      confirmLabel: 'Regenerate',
    });
    if (!ok) return;
    const abort = new AbortController();
    controller.current = abort;
    setProgress('Starting');
    try {
      const { present } = await studioRepo.presentSources(db(), record.sources);
      if (!present.length && !record.topic && record.sources.length) throw new Error('Every source it used was deleted, and it has no topic to work from.');
      await generate(
        { kind: record.kind, topic: record.topic, settings: record.settings, sources: present, conceptId: record.conceptId, courseId: record.courseId, courseName: record.courseName },
        { replaceId: record.id, signal: abort.signal, onProgress: setProgress },
      );
      showToast({ message: 'Regenerated', actionLabel: 'Undo', onAction: () => void undo() });
    } catch (e) {
      if (!isAbort(e) && !abort.signal.aborted) showError(e, 'Could not regenerate');
    } finally {
      if (controller.current === abort) controller.current = null;
      setProgress(null);
    }
  };

  const undo = async () => {
    const restored = await mutate(['studio'], () => studioRepo.undoRegenerate(db(), record.id)).catch((e: unknown) => {
      showError(e);
      return false;
    });
    if (restored) showToast({ message: 'Previous version restored' });
  };

  const remove = async () => {
    const ok = await confirm({ title: `Delete this ${info.label.toLowerCase()}?`, message: 'It is removed from this device, with any progress and questions on it.', confirmLabel: 'Delete', destructive: true });
    if (!ok) return;
    await mutate(['studio'], () => studioRepo.remove(db(), record.id)).catch(showError);
    router.back();
  };

  const sourceLines = summarize(record.sources);
  const generated = new Date(record.generatedAt).toLocaleDateString(undefined, { dateStyle: 'medium' });

  return (
    <Screen
      eyebrow={[info.label, record.courseName].filter(Boolean).join(' · ')}
      title={record.title}
      subtitle={`${describeSettings(record.kind, record.settings)} · made ${generated}`}
      back
      actions={
        <View style={styles.actions}>
          {record.hasPrevious && !running ? <IconButton icon={Undo2} label="Undo the last regeneration" onPress={undo} /> : null}
          <IconButton icon={RefreshCw} label="Regenerate" onPress={regenerate} disabled={running} />
          <IconButton icon={Trash} label="Delete" onPress={remove} disabled={running} />
        </View>
      }
    >
      <View style={styles.page}>
        {running ? (
          <View style={[styles.banner, { backgroundColor: colors.raised, borderColor: colors.hairline }]} accessibilityLiveRegion="polite">
            <ActivityIndicator size="small" color={colors.primary} />
            <Text variant="small" tone="secondary" style={{ flex: 1 }}>
              {progress}
            </Text>
            <Button label="Stop" size="sm" variant="ghost" onPress={() => controller.current?.abort()} />
          </View>
        ) : freshness.state !== 'fresh' ? (
          <View style={[styles.banner, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
            <Text variant="small" tone="secondary" style={{ flex: 1 }}>
              {freshness.reason}
            </Text>
            {configured ? <Button label="Regenerate" icon={RefreshCw} size="sm" onPress={regenerate} /> : null}
          </View>
        ) : null}

        {content ? (
          <ArtifactBody loaded={loaded} content={content} />
        ) : (
          <EmptyState
            icon={FileWarning}
            title="This item could not be read"
            body="Its stored content no longer passes Emerald's checks, so it is not shown. Regenerate it, or delete it."
            action={configured ? <Button label="Regenerate" icon={RefreshCw} onPress={regenerate} /> : undefined}
          />
        )}

        <View style={{ gap: space[1] }}>
          {sourceLines.length ? (
            <Text variant="caption" tone="muted">
              From {sourceLines.join('; ')}.
            </Text>
          ) : (
            <Text variant="caption" tone="muted">
              Written from general knowledge (no material attached).
            </Text>
          )}
          {record.warnings.map((w) => (
            <Text key={w} variant="caption" tone="muted">
              {w}
            </Text>
          ))}
          <Text variant="caption" tone="muted">
            Generated by AI{record.model ? ` (${record.model})` : ''}. Check important facts against your course material.
          </Text>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { maxWidth: 920, width: '100%', alignSelf: 'flex-start', gap: space[4] },
  actions: { flexDirection: 'row', gap: space[1] },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space[3], borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[3] },
});
