import { useLocalSearchParams } from 'expo-router';
import { X } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FieldLabel, FormSheet, IconButton, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { documentsRepo, type DocumentSummary } from '@/database/repositories/documents';
import {
  examPlansRepo,
  MAX_REQUIREMENTS,
  parseRequirementLines,
  REQUIREMENT_SOURCE_LABELS,
  REQUIREMENT_SOURCES,
  validatePlan,
  type ExamPlan,
  type Requirement,
  type RequirementSource,
} from '@/database/repositories/examPlans';
import { examsRepo } from '@/database/repositories/exams';
import { parseOptionalNumber } from '@/features/exams/ExamFormScreen';
import { Chip } from '@/features/practice/components';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { space } from '@/theme/tokens';
import type { Exam } from '@/types/models';

/** Goal, weekly hours, the course's own requirements and the material to study from. */
export function ExamPrepFormScreen() {
  const { examId } = useLocalSearchParams<{ examId: string }>();
  const { data, loading } = useQuery(
    async () => {
      const exam = await examsRepo.get(db(), examId);
      if (!exam) return null;
      const [plan, documents] = await Promise.all([examPlansRepo.get(db(), examId), documentsRepo.list(db(), { courseId: exam.courseId })]);
      return { exam, plan, documents: documents.filter((d) => d.deletedAt == null) };
    },
    [],
    [examId],
  );
  if (loading) return null;
  if (!data) {
    return (
      <FormSheet title="Exam not found" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">This exam no longer exists.</Text>
      </FormSheet>
    );
  }
  return <PrepForm exam={data.exam} plan={data.plan} documents={data.documents} />;
}

function PrepForm({ exam, plan, documents }: { exam: Exam; plan: ExamPlan; documents: DocumentSummary[] }) {
  const [target, setTarget] = useState(plan.target);
  const [hours, setHours] = useState(plan.hoursPerWeek != null ? String(plan.hoursPerWeek) : '');
  const [requirements, setRequirements] = useState<Requirement[]>(plan.requirements);
  const [draft, setDraft] = useState('');
  const [draftSource, setDraftSource] = useState<RequirementSource>('professor');
  const [sources, setSources] = useState<string[]>(plan.sources.filter((id) => documents.some((d) => d.id === id)));
  const [dirty, setDirty] = useState(false);

  const touch = () => setDirty(true);
  const addDraft = () => {
    const add = parseRequirementLines(draft, draftSource);
    if (!add.length) return;
    setRequirements((r) => [...r, ...add].slice(0, MAX_REQUIREMENTS));
    setDraft('');
    touch();
  };

  const hoursValue = parseOptionalNumber(hours);
  const pending = parseRequirementLines(draft, draftSource);
  const input = { target: target.trim(), hoursPerWeek: hoursValue, requirements: [...requirements, ...pending].slice(0, MAX_REQUIREMENTS), sources };
  const problem = Number.isNaN(hoursValue) ? 'Use a number for hours per week' : validatePlan(input);

  const save = async () => {
    if (problem) throw new Error(problem);
    await mutate(['exams'], () => examPlansRepo.save(db(), exam.id, input));
  };

  return (
    <FormSheet title={`Prepare for ${exam.title}`} onSave={save} dirty={dirty || draft.trim().length > 0}>
      <TextField
        label="Your goal"
        value={target}
        onChangeText={(v) => {
          setTarget(v);
          touch();
        }}
        placeholder="Understand every proof well enough to explain it"
        helper="In your own words. Emerald never predicts a grade."
      />
      <TextField
        label="Hours per week"
        value={hours}
        onChangeText={(v) => {
          setHours(v);
          touch();
        }}
        keyboardType="decimal-pad"
        placeholder="6"
      />
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Requirements" hint="What the syllabus or professor says: allowed aids, chapters, question style" />
        {requirements.map((r, i) => (
          <View key={`${i}-${r.text}`} style={styles.reqRow}>
            <Text style={{ flex: 1 }}>{r.text}</Text>
            <Text variant="small" tone="muted">
              {REQUIREMENT_SOURCE_LABELS[r.source]}
            </Text>
            <IconButton
              icon={X}
              label={`Remove ${r.text}`}
              size={36}
              onPress={() => {
                setRequirements((list) => list.filter((_, j) => j !== i));
                touch();
              }}
            />
          </View>
        ))}
        <TextField
          label="Add requirements"
          value={draft}
          onChangeText={setDraft}
          multiline
          placeholder={'One per line\nOne handwritten formula sheet allowed'}
          onBlur={addDraft}
          helper="Lines are added when you leave the field or save."
        />
        <View style={styles.chips}>
          {REQUIREMENT_SOURCES.map((s) => (
            <Chip key={s} label={REQUIREMENT_SOURCE_LABELS[s]} selected={draftSource === s} onPress={() => setDraftSource(s)} />
          ))}
        </View>
      </View>
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Study from" hint="Documents of this course" />
        {documents.length ? (
          <View style={styles.chips}>
            {documents.map((d) => (
              <Chip
                key={d.id}
                role="checkbox"
                label={d.title}
                selected={sources.includes(d.id)}
                onPress={() => {
                  setSources((list) => (list.includes(d.id) ? list.filter((x) => x !== d.id) : [...list, d.id]));
                  touch();
                }}
              />
            ))}
          </View>
        ) : (
          <Text variant="small" tone="muted">
            No documents in this course yet.
          </Text>
        )}
      </View>
      {problem && dirty ? (
        <Text variant="small" tone="danger">
          {problem}
        </Text>
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  reqRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
