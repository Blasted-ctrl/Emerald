import { useLocalSearchParams } from 'expo-router';
import { ArrowLeftRight } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, FieldLabel, FormSheet, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { knowledgeRepo, type Concept, type ConceptEdge } from '@/database/repositories/knowledge';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { Stepper } from '@/features/practice/components';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { EDGE_HINTS, EDGE_LABELS, EDGE_TYPES, edgeProblem, isSymmetric, type EdgeType } from './model';

const MAX_MATCHES = 24;

export function EdgeFormScreen() {
  const { id, from } = useLocalSearchParams<{ id?: string; from?: string }>();
  const concepts = useQuery(() => knowledgeRepo.listConcepts(db()), ['knowledge']);
  const edge = useQuery(async () => (id ? ((await knowledgeRepo.listEdges(db())).find((e) => e.id === id) ?? null) : null), [], [id]);
  if (concepts.loading || edge.loading) return null;
  const list = concepts.data ?? [];
  if ((id && !edge.data) || (!id && !list.some((c) => c.id === from))) {
    return (
      <FormSheet title="Connection" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">{id ? 'This connection no longer exists.' : 'Open a concept first, then add a connection from it.'}</Text>
      </FormSheet>
    );
  }
  return edge.data ? <EditEdge edge={edge.data} concepts={list} /> : <NewEdge fromId={from!} concepts={list} />;
}

function NewEdge({ fromId, concepts }: { fromId: string; concepts: Concept[] }) {
  const { colors } = useTheme();
  const [source, setSource] = useState(fromId);
  const [target, setTarget] = useState<string | null>(null);
  const [type, setType] = useState<EdgeType>('prerequisite_of');
  const [query, setQuery] = useState('');
  const [explanation, setExplanation] = useState('');
  const [evidence, setEvidence] = useState('');
  const [confidence, setConfidence] = useState(0.7);
  const [references, setReferences] = useState('');
  const [showErrors, setShowErrors] = useState(false);

  const fixed = concepts.find((c) => c.id === fromId)!;
  const otherId = source === fromId ? target : source;
  const other = concepts.find((c) => c.id === otherId) ?? null;
  const name = (id: string | null) => concepts.find((c) => c.id === id)?.name ?? '…';
  const toId = source === fromId ? target : fromId;
  const q = query.trim().toLowerCase();
  const matches = concepts
    .filter((c) => c.id !== fromId && (!q || c.name.toLowerCase().includes(q) || (c.courseName ?? '').toLowerCase().includes(q)))
    .slice(0, MAX_MATCHES);
  const problem = edgeProblem({ fromId: source ?? '', toId: toId ?? '', type, explanation, confidence });

  const save = async () => {
    setShowErrors(true);
    if (problem) throw new Error(problem);
    await mutate(['knowledge'], () =>
      knowledgeRepo.addEdge(db(), {
        fromId: source,
        toId: toId!,
        type,
        explanation,
        evidence,
        confidence,
        references: references.split('\n'),
        origin: 'user',
      }),
    );
  };

  return (
    <FormSheet title={`Connect ${fixed.name}`} saveLabel="Add connection" onSave={save} canSave={!!other && !!explanation.trim()} dirty={!!explanation || !!target}>
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Type" required />
        <FilterChips accessibilityLabel="Connection type" value={type} onChange={setType} options={EDGE_TYPES.map((t) => ({ value: t, label: EDGE_LABELS[t] }))} />
        <Text variant="caption" tone="muted">
          {EDGE_HINTS[type]}
        </Text>
      </View>
      <View style={{ gap: space[2] }}>
        <TextField label="Other concept" required value={query} onChangeText={setQuery} placeholder="Search concepts" />
        {matches.length ? (
          <FilterChips
            accessibilityLabel="Other concept"
            value={otherId ?? ''}
            onChange={(v) => (source === fromId ? setTarget(v) : setSource(v))}
            options={matches.map((c) => ({ value: c.id, label: c.name, color: c.courseColor }))}
          />
        ) : (
          <Text variant="caption" tone="muted">
            No other concepts match.
          </Text>
        )}
      </View>
      <View style={[styles.preview, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
        <Text variant="body" style={{ flex: 1 }}>
          <Text variant="bodyMedium">{name(source)}</Text>
          {` — ${EDGE_LABELS[type].toLowerCase()} — `}
          <Text variant="bodyMedium">{other ? name(toId) : 'choose a concept'}</Text>
        </Text>
        {!isSymmetric(type) ? (
          <Button
            label="Swap"
            size="sm"
            variant="ghost"
            icon={ArrowLeftRight}
            disabled={!other}
            onPress={() => {
              if (source === fromId) {
                setSource(target!);
                setTarget(null);
              } else {
                setTarget(source);
                setSource(fromId);
              }
            }}
          />
        ) : null}
      </View>
      <TextField
        label="Explanation"
        required
        value={explanation}
        onChangeText={setExplanation}
        multiline
        placeholder="How exactly are they connected? A similarity in name is not enough."
        error={showErrors ? problem : null}
      />
      <TextField label="Evidence" value={evidence} onChangeText={setEvidence} multiline placeholder="Where you saw it: a derivation, an example, a lecture" />
      <Stepper label="Confidence" value={confidence} onChange={setConfidence} min={0} max={1} step={0.1} format={(n) => `${Math.round(n * 100)}%`} />
      <TextField label="References" value={references} onChangeText={setReferences} multiline placeholder="One per line: book section, page, URL" />
    </FormSheet>
  );
}

function EditEdge({ edge, concepts }: { edge: ConceptEdge; concepts: Concept[] }) {
  const { colors } = useTheme();
  const [explanation, setExplanation] = useState(edge.explanation);
  const [evidence, setEvidence] = useState(edge.evidence);
  const [confidence, setConfidence] = useState(edge.confidence);
  const [references, setReferences] = useState(edge.references.join('\n'));
  const [dirty, setDirty] = useState(false);
  const name = (id: string) => concepts.find((c) => c.id === id)?.name ?? 'Deleted concept';
  const problem = edgeProblem({ fromId: edge.fromId, toId: edge.toId, type: edge.type, explanation, confidence });
  const touch = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
  };
  const save = async () => {
    if (problem) throw new Error(problem);
    await mutate(['knowledge'], () => knowledgeRepo.updateEdge(db(), edge.id, { explanation, evidence, confidence, references: references.split('\n') }));
  };
  return (
    <FormSheet title="Edit connection" onSave={save} canSave={!problem} dirty={dirty}>
      <View style={[styles.preview, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
        <Text variant="body" style={{ flex: 1 }}>
          <Text variant="bodyMedium">{name(edge.fromId)}</Text>
          {` — ${EDGE_LABELS[edge.type].toLowerCase()} — `}
          <Text variant="bodyMedium">{name(edge.toId)}</Text>
        </Text>
      </View>
      <Text variant="caption" tone="muted">
        {edge.origin === 'user' ? 'Added by you' : edge.origin === 'ai' ? 'Suggested by AI' : 'From course structure'} · {edge.status}
      </Text>
      <TextField label="Explanation" required value={explanation} onChangeText={touch(setExplanation)} multiline error={problem} />
      <TextField label="Evidence" value={evidence} onChangeText={touch(setEvidence)} multiline />
      <Stepper label="Confidence" value={confidence} onChange={touch(setConfidence)} min={0} max={1} step={0.1} format={(n) => `${Math.round(n * 100)}%`} />
      <TextField label="References" value={references} onChangeText={touch(setReferences)} multiline placeholder="One per line" />
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space[3],
  },
});
