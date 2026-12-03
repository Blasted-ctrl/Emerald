import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { DateTimeField, FieldLabel, FormSheet, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { Stepper } from '@/features/practice/components';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { space } from '@/theme/tokens';

import { EVIDENCE_KIND_LABELS, EVIDENCE_KINDS, type EvidenceKind, type SourceKind } from './model';

const KIND_HINTS: Record<EvidenceKind, string> = {
  recall: 'Remembered a fact, definition or formula',
  procedure: 'Carried out a method to get an answer',
  explanation: 'Explained why, in your own words',
  modeling: 'Turned a situation into a model or equation',
  interpretation: 'Said what a result means',
  transfer: 'Used it on an unfamiliar problem in a new context',
  strategy: 'Chose the right approach before solving',
};

type OutcomeChoice = 'solved' | 'partly' | 'not';
const OUTCOME: Record<OutcomeChoice, number> = { solved: 1, partly: 0.5, not: 0 };
type SourceChoice = Extract<SourceKind, 'self_check' | 'tutor' | 'lab_prediction' | 'manual'>;

/** Logs one result by hand: a self-check, a tutor session, a lab prediction. */
export function EvidenceFormScreen() {
  const { conceptId, kind } = useLocalSearchParams<{ conceptId?: string; kind?: string }>();
  const concept = useQuery(async () => (conceptId ? knowledgeRepo.getConcept(db(), conceptId) : null), [], [conceptId]);
  const [evidenceKind, setKind] = useState<EvidenceKind>(EVIDENCE_KINDS.includes(kind as EvidenceKind) ? (kind as EvidenceKind) : 'procedure');
  const [outcome, setOutcome] = useState<OutcomeChoice>('solved');
  const [independent, setIndependent] = useState<'yes' | 'no'>('yes');
  const [hints, setHints] = useState(0);
  const [confidence, setConfidence] = useState<'skip' | '1' | '2' | '3' | '4' | '5'>('skip');
  const [difficulty, setDifficulty] = useState<'unset' | 'easy' | 'medium' | 'hard'>('unset');
  const [source, setSource] = useState<SourceChoice>('self_check');
  const [occurredAt, setOccurredAt] = useState<number | null>(() => Date.now());
  const [notes, setNotes] = useState('');

  if (concept.loading) return null;
  if (!concept.data) {
    return (
      <FormSheet title="Log a result" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">Open a concept first, then log a result for it.</Text>
      </FormSheet>
    );
  }
  const c = concept.data;

  const save = async () => {
    await mutate(['knowledge'], () =>
      knowledgeRepo.addEvidence(db(), {
        conceptId: c.id,
        sourceKind: source,
        occurredAt: occurredAt ?? Date.now(),
        outcome: OUTCOME[outcome],
        independent: independent === 'yes',
        hintsUsed: hints,
        kind: evidenceKind,
        difficulty: difficulty === 'unset' ? null : { easy: 0.3, medium: 0.5, hard: 0.8 }[difficulty],
        confidence: confidence === 'skip' ? null : Number(confidence),
        delayDays: null,
        notes,
      }),
    );
  };

  return (
    <FormSheet title={`Log a result: ${c.name}`} saveLabel="Log result" onSave={save} dirty={!!notes}>
      <View style={{ gap: space[2] }}>
        <FieldLabel label="What you did" />
        <FilterChips accessibilityLabel="Kind of evidence" value={evidenceKind} onChange={setKind} options={EVIDENCE_KINDS.map((k) => ({ value: k, label: EVIDENCE_KIND_LABELS[k] }))} />
        <Text variant="caption" tone="muted">
          {KIND_HINTS[evidenceKind]}
        </Text>
      </View>
      <View style={{ gap: space[2] }}>
        <FieldLabel label="How sure were you before checking?" hint="Used for calibration" />
        <SegmentedControl
          accessibilityLabel="Confidence before checking"
          value={confidence}
          onChange={setConfidence}
          options={[
            { value: 'skip', label: 'Skip' },
            { value: '1', label: '1' },
            { value: '2', label: '2' },
            { value: '3', label: '3' },
            { value: '4', label: '4' },
            { value: '5', label: '5' },
          ]}
        />
      </View>
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Result" />
        <SegmentedControl
          accessibilityLabel="Result"
          value={outcome}
          onChange={setOutcome}
          options={[
            { value: 'solved', label: 'Correct' },
            { value: 'partly', label: 'Partly' },
            { value: 'not', label: 'Not correct' },
          ]}
        />
      </View>
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Worked on your own" hint="No notes, solutions or help from others" />
        <SegmentedControl
          accessibilityLabel="Worked on your own"
          value={independent}
          onChange={setIndependent}
          options={[
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'With help' },
          ]}
        />
      </View>
      <Stepper label="Hints used" value={hints} onChange={setHints} min={0} max={10} />
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Difficulty" />
        <SegmentedControl
          accessibilityLabel="Difficulty"
          value={difficulty}
          onChange={setDifficulty}
          options={[
            { value: 'unset', label: 'Not set' },
            { value: 'easy', label: 'Easy' },
            { value: 'medium', label: 'Medium' },
            { value: 'hard', label: 'Hard' },
          ]}
        />
      </View>
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Source" />
        <FilterChips
          accessibilityLabel="Source"
          value={source}
          onChange={setSource}
          options={[
            { value: 'self_check', label: 'Self-check' },
            { value: 'tutor', label: 'Tutor session' },
            { value: 'lab_prediction', label: 'Lab prediction' },
            { value: 'manual', label: 'Other' },
          ]}
        />
      </View>
      <DateTimeField label="When" value={occurredAt} onChange={setOccurredAt} allowClear={false} />
      <TextField label="Notes" value={notes} onChangeText={setNotes} multiline placeholder="The problem, or what went well or wrong" />
    </FormSheet>
  );
}
