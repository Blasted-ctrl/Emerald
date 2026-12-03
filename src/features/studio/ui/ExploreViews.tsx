import { useRouter } from 'expo-router';
import { FlaskConical, Network } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Text } from '@/components/ui';
import { catalogueEntry } from '@/features/lab/catalogue';
import { ExperimentView } from '@/features/lab/ExperimentView';
import type { Visualization } from '@/features/lab/schema';
import { space } from '@/theme/tokens';

import {
  CHANGE_LABELS,
  REPRESENTATION_LABELS,
  type Exactness,
  type ReverseContent,
  type TranslatorContent,
  type WhatIfContent,
} from '../validate/explore';
import { Block, Bullets, Chip, Cites, PredictReveal, Rich } from './parts';
import { isBool, isString, storedArray, useArtifactState } from './useArtifactState';

const EXACTNESS_LABELS: Record<Exactness, string> = {
  exact: 'Exact',
  approximate: 'Numerical approximation',
  simulated: 'Simulation',
  qualitative: 'Qualitative',
};

export function LabLink({ id, label = 'Open in the Lab' }: { id: string | null; label?: string }) {
  const router = useRouter();
  const entry = id ? catalogueEntry(id) : undefined;
  if (!entry) return null;
  return (
    <Button
      label={`${label}: ${entry.title}`}
      icon={FlaskConical}
      size="sm"
      onPress={() => router.push({ pathname: '/lab/[id]', params: { id: entry.id } })}
    />
  );
}

export function ConceptLink({ id, name }: { id: string | null; name: string }) {
  const router = useRouter();
  if (!id) return null;
  return <Button label={`${name} in Knowledge`} icon={Network} size="sm" variant="ghost" onPress={() => router.push({ pathname: '/knowledge', params: { concept: id } })} />;
}

/** An interactive Lab graph; slider changes stay on screen and are not saved. */
function EmbeddedViz({ viz }: { viz: Visualization }) {
  const [current, setCurrent] = useState(viz);
  return <ExperimentView viz={current} onChange={setCurrent} compact />;
}

// ---- Concept Translator ------------------------------------------------------------------

type PracticeState = { attempts: string[]; revealed: boolean[] };

export function TranslatorView({ artifactId, data, stored }: { artifactId: string; data: TranslatorContent; stored: unknown }) {
  const [tab, setTab] = useState(data.representations[0]?.kind ?? 'verbal');
  const n = data.translations.length;
  const [state, setState] = useArtifactState<PracticeState>(artifactId, () => ({
    attempts: storedArray(stored, 'attempts', n, '', isString),
    revealed: storedArray(stored, 'revealed', n, false, isBool),
  }));
  const rep = data.representations.find((r) => r.kind === tab) ?? data.representations[0]!;
  return (
    <View style={styles.stack}>
      <View style={styles.chips}>
        {data.representations.map((r) => (
          <Chip key={r.kind} label={REPRESENTATION_LABELS[r.kind]} selected={r.kind === rep.kind} onPress={() => setTab(r.kind)} />
        ))}
      </View>
      <Block title={rep.title} detail={EXACTNESS_LABELS[rep.exactness]}>
        <Rich text={rep.body} />
        {rep.visualization ? <EmbeddedViz key={rep.kind} viz={rep.visualization} /> : null}
        {rep.limits ? <Rich size="sm" text={`**${rep.kind === 'analogy' ? 'Where the analogy breaks' : 'Limits'}:** ${rep.limits}`} /> : null}
        <Cites list={rep.citations} />
      </Block>
      {data.consistency ? (
        <Block title="How the representations connect">
          <Rich text={data.consistency} />
        </Block>
      ) : null}
      {data.translations.length ? (
        <Block title="Translate between them" detail="Write your translation first, then compare.">
          {data.translations.map((t, i) => (
            <View key={i} style={{ gap: space[1] }}>
              <Text variant="caption" tone="muted">
                {REPRESENTATION_LABELS[t.from]} → {REPRESENTATION_LABELS[t.to]}
              </Text>
              <PredictReveal
                question={t.prompt}
                label="Your translation"
                prediction={state.attempts[i] ?? ''}
                revealed={!!state.revealed[i]}
                onPredict={(text) => setState((s) => ({ ...s, attempts: s.attempts.map((a, j) => (j === i ? text : a)) }))}
                onReveal={() => setState((s) => ({ ...s, revealed: s.revealed.map((r, j) => (j === i ? true : r)) }))}
              >
                <Rich text={t.answer} />
              </PredictReveal>
            </View>
          ))}
        </Block>
      ) : null}
      {data.omitted.length ? (
        <Text variant="caption" tone="muted">
          Left out as not meaningful here: {data.omitted.map((o) => `${REPRESENTATION_LABELS[o.kind].toLowerCase()} (${o.reason})`).join('; ')}
        </Text>
      ) : null}
      <View style={styles.chips}>
        <ConceptLink id={data.conceptId} name={data.concept} />
      </View>
    </View>
  );
}

// ---- Reverse Engineering -----------------------------------------------------------------

export function ReverseView({ artifactId, data, stored }: { artifactId: string; data: ReverseContent; stored: unknown }) {
  const n = data.stages.length;
  const [state, setState] = useArtifactState<PracticeState>(artifactId, () => ({
    attempts: storedArray(stored, 'attempts', n, '', isString),
    revealed: storedArray(stored, 'revealed', n, false, isBool),
  }));
  // Stages open one at a time: the next appears once the current one is revealed.
  const open = Math.min(n, state.revealed.findIndex((r) => !r) === -1 ? n : state.revealed.findIndex((r) => !r) + 1);
  const finished = state.revealed.every(Boolean);
  return (
    <View style={styles.stack}>
      <Block title="The system">
        <Rich text={data.system} />
        <View style={styles.chips}>
          <LabLink id={data.labExperimentId} label="Watch it" />
        </View>
      </Block>
      {data.stages.slice(0, open).map((s, i) => (
        <Block key={i} title={`Stage ${i + 1} of ${n}`}>
          <Rich text={s.observation} />
          <PredictReveal
            question={`**${s.question}**`}
            label="Your explanation"
            prediction={state.attempts[i] ?? ''}
            revealed={!!state.revealed[i]}
            onPredict={(text) => setState((st) => ({ ...st, attempts: st.attempts.map((a, j) => (j === i ? text : a)) }))}
            onReveal={() => setState((st) => ({ ...st, revealed: st.revealed.map((r, j) => (j === i ? true : r)) }))}
          >
            <Rich text={s.reveal} />
            {s.principle ? <Rich size="sm" text={`**Principle:** ${s.principle}`} /> : null}
          </PredictReveal>
        </Block>
      ))}
      {finished ? (
        <>
          {data.principles.length ? (
            <Block title="Governing principles">
              {data.principles.map((p, i) => (
                <View key={i} style={{ gap: space[1] }}>
                  <Text variant="label">{p.name}</Text>
                  <Rich text={p.statement} />
                  <View style={styles.chips}>
                    <ConceptLink id={p.conceptId} name={p.name} />
                  </View>
                </View>
              ))}
            </Block>
          ) : null}
          {data.formalization ? (
            <Block title="Formally">
              <Rich text={data.formalization} />
            </Block>
          ) : null}
          {data.transfer ? (
            <Block title="Transfer">
              <Rich text={data.transfer} />
            </Block>
          ) : null}
          <Cites list={data.citations} />
        </>
      ) : null}
    </View>
  );
}

// ---- What If -----------------------------------------------------------------------------

type Rating = 'right' | 'partly' | 'wrong';
type WhatIfState = PracticeState & { ratings: (Rating | null)[] };
const isRating = (v: unknown): v is Rating => v === 'right' || v === 'partly' || v === 'wrong';

export function WhatIfView({ artifactId, data, stored }: { artifactId: string; data: WhatIfContent; stored: unknown }) {
  const n = data.scenarios.length;
  const [state, setState] = useArtifactState<WhatIfState>(artifactId, () => ({
    attempts: storedArray(stored, 'attempts', n, '', isString),
    revealed: storedArray(stored, 'revealed', n, false, isBool),
    ratings: storedArray<Rating | null>(stored, 'ratings', n, null, (v): v is Rating | null => v === null || isRating(v)),
  }));
  const rated = state.ratings.filter(Boolean).length;
  const right = state.ratings.filter((r) => r === 'right').length;
  const partly = state.ratings.filter((r) => r === 'partly').length;
  return (
    <View style={styles.stack}>
      <Block title="Baseline">
        <Rich text={data.baseline} />
        {data.assumptions.length ? (
          <>
            <Text variant="label" tone="secondary">
              Assumptions
            </Text>
            <Bullets items={data.assumptions} />
          </>
        ) : null}
        <View style={styles.chips}>
          <LabLink id={data.labExperimentId} label="Try it" />
        </View>
      </Block>
      {data.scenarios.map((s, i) => (
        <Block key={i} title={`What if ${s.change.replace(/^what if\s*/i, '')}`} detail={CHANGE_LABELS[s.kind]}>
          <PredictReveal
            question={s.question}
            prediction={state.attempts[i] ?? ''}
            revealed={!!state.revealed[i]}
            onPredict={(text) => setState((st) => ({ ...st, attempts: st.attempts.map((a, j) => (j === i ? text : a)) }))}
            onReveal={() => setState((st) => ({ ...st, revealed: st.revealed.map((r, j) => (j === i ? true : r)) }))}
          >
            <Rich text={`**What happens:** ${s.outcome}`} />
            {s.explanation ? <Rich text={s.explanation} /> : null}
            {state.attempts[i] ? (
              <View style={{ gap: space[2] }}>
                <Text variant="caption" tone="muted">
                  How close was your prediction?
                </Text>
                <View style={styles.chips}>
                  {(['right', 'partly', 'wrong'] as const).map((r) => (
                    <Chip
                      key={r}
                      label={r === 'right' ? 'Right' : r === 'partly' ? 'Partly' : 'Wrong'}
                      selected={state.ratings[i] === r}
                      onPress={() => setState((st) => ({ ...st, ratings: st.ratings.map((x, j) => (j === i ? r : x)) }))}
                    />
                  ))}
                </View>
              </View>
            ) : null}
          </PredictReveal>
        </Block>
      ))}
      {rated ? (
        <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
          Predictions so far: {right} right, {partly} partly right, {rated - right - partly} wrong. What matters is the reasoning, not the score.
        </Text>
      ) : null}
      <Cites list={data.citations} />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space[4] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
