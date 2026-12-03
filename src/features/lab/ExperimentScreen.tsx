import { useRouter } from 'expo-router';
import { FlaskConical, Network, RotateCcw, Save } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, EmptyState, Screen, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { labRepo } from '@/database/repositories/lab';
import { useQuery } from '@/hooks/useQuery';
import { showError, showToast } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';

import { catalogueEntry, entryForVisualization } from './catalogue';
import { ExperimentView } from './ExperimentView';
import { PredictionPanel, type PredictionStage } from './PredictionPanel';
import { LIMITS, type Visualization } from './schema';
import { labMutate, useLabVersion } from './store';
import { NotesCard, PanelSection, useLabLayout } from './ui/Panel';

/** Route entry: a catalogue experiment by id, or a saved one when `savedId` is set. */
export function ExperimentScreen({ entryId, savedId }: { entryId: string; savedId?: string }) {
  const version = useLabVersion((s) => s.version);
  // Only the first load matters: later saves from this screen must not reset the workspace.
  const [loadedAt] = useState(version);
  const saved = useQuery(() => (savedId ? labRepo.getExperiment(db(), savedId) : Promise.resolve(null)), [], [savedId, loadedAt]);

  if (savedId) {
    if (saved.loading) return <Screen title="Lab" back>{null}</Screen>;
    const s = saved.data;
    if (!s) {
      return (
        <Screen title="Lab" back>
          <EmptyState icon={FlaskConical} title="Experiment not found" body="It may have been deleted." />
        </Screen>
      );
    }
    if (!s.valid) {
      return (
        <Screen title={s.title || 'Lab'} back>
          <EmptyState icon={FlaskConical} title="This saved experiment cannot be opened" body={`It failed validation, so it is not drawn: ${s.errors.slice(0, 3).join('; ')}`} />
        </Screen>
      );
    }
    return <ExperimentWorkspace key={s.id} initial={s.viz} savedId={s.id} savedTitle={s.title} />;
  }

  const entry = catalogueEntry(entryId);
  if (!entry) {
    return (
      <Screen title="Lab" back>
        <EmptyState icon={FlaskConical} title="No such experiment" />
      </Screen>
    );
  }
  return <ExperimentWorkspace key={entry.id} initial={entry.create()} />;
}

function ExperimentWorkspace({ initial, savedId: initialSavedId, savedTitle }: { initial: Visualization; savedId?: string; savedTitle?: string }) {
  const router = useRouter();
  const { wide } = useLabLayout();
  const entry = entryForVisualization(initial);
  const [viz, setViz] = useState(initial);
  const [generation, setGeneration] = useState(0);
  const [stage, setStage] = useState<PredictionStage>('idle');
  const [savedId, setSavedId] = useState(initialSavedId);
  const [name, setName] = useState(savedTitle ?? initial.title);
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setViz(initial);
    setGeneration((g) => g + 1);
    setStage('idle');
  };

  const save = async (asNew: boolean) => {
    const title = name.trim() || viz.title;
    setSaving(true);
    try {
      const id = await labMutate(() => labRepo.saveExperiment(db(), { id: asNew ? undefined : savedId, title, viz: { ...viz, title } }));
      setSavedId(id);
      setName(title);
      showToast({ message: asNew || !savedId ? 'Saved to the Lab' : 'Changes saved' });
    } catch (e) {
      showError(e, 'Could not save the experiment');
    } finally {
      setSaving(false);
    }
  };

  const aside = (
    <>
      <PredictionPanel viz={viz} stage={stage} onStageChange={setStage} />
      <PanelSection title={savedId ? 'Saved experiment' : 'Save this setup'}>
        <TextField label="Name" value={name} onChangeText={setName} maxLength={LIMITS.title} returnKeyType="done" />
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Button label={savedId ? 'Save changes' : 'Save'} icon={Save} variant={savedId ? 'secondary' : 'primary'} loading={saving} onPress={() => save(false)} style={{ flex: 1 }} />
          {savedId ? <Button label="Save as new" disabled={saving} onPress={() => save(true)} /> : null}
        </View>
      </PanelSection>
      <NotesCard assumptions={entry?.assumptions} steps={viz.steps} sources={viz.sources} />
    </>
  );

  return (
    <Screen
      title={savedId ? name || viz.title : (entry?.title ?? viz.title)}
      eyebrow={savedId ? 'Saved experiment' : 'Lab'}
      subtitle={wide ? entry?.summary : undefined}
      back
      scroll={!wide}
      actions={
        <>
          {entry ? (
            <Button label="Connections" icon={Network} size="sm" variant="ghost" onPress={() => router.push({ pathname: '/connections', params: { from: `lab:${entry.id}` } })} />
          ) : null}
          <Button label="Reset" icon={RotateCcw} size="sm" variant="ghost" onPress={reset} accessibilityHint="Restores the starting settings" />
        </>
      }
    >
      {stage === 'predicting' ? (
        <Card style={{ padding: space[3], marginBottom: space[4] }}>
          <Text variant="small" tone="secondary">
            Results are hidden until you run your prediction.
          </Text>
        </Card>
      ) : null}
      <ExperimentView key={generation} viz={viz} onChange={setViz} hidden={stage === 'predicting'} aside={aside} />
    </Screen>
  );
}
