import { useLocalSearchParams } from 'expo-router';
import { Plus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Divider, FieldLabel, FormSheet, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { blueprintsRepo, type BlueprintListItem } from '@/database/repositories/blueprints';
import { coursesRepo } from '@/database/repositories/courses';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { parseOptionalNumber } from '@/features/exams/ExamFormScreen';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showToast } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';
import type { Course } from '@/types/models';

import { ASSESSMENT_FORMATS, ASSESSMENT_HINTS, ASSESSMENT_LABELS, ASSESSMENT_TYPES } from './assessment';
import {
  BLUEPRINT_TEMPLATES,
  BLUEPRINT_VERSION,
  blueprintPoints,
  blueprintQuestionCount,
  cleanSpec,
  emptySection,
  MAX_SECTION_COUNT,
  MAX_SECTION_POINTS,
  MAX_SECTIONS,
  validateBlueprint,
  type BlueprintSection,
  type BlueprintSpec,
} from './blueprint';
import { Chip, Stepper } from './components';
import { QUESTION_TYPE_LABELS, type Difficulty } from './model';

const DIFFICULTY_OPTIONS: { value: Difficulty; label: string }[] = [
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
  { value: 'mixed', label: 'Mixed' },
];

export function BlueprintFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const existing = useQuery(async () => (id ? blueprintsRepo.get(db(), id) : null), [], [id]);
  if (courses.loading || existing.loading) return null;
  if (id && !existing.data) {
    return (
      <FormSheet title="Blueprint not found" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">This blueprint no longer exists.</Text>
      </FormSheet>
    );
  }
  return <BlueprintForm key={id ?? 'new'} courses={courses.data ?? []} initial={existing.data ?? null} />;
}

function BlueprintForm({ courses, initial }: { courses: Course[]; initial: BlueprintListItem | null }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [courseId, setCourseId] = useState<string | null>(initial?.courseId ?? null);
  const [timeLimit, setTimeLimit] = useState(initial?.spec.timeLimitMinutes != null ? String(initial.spec.timeLimitMinutes) : '');
  const [sections, setSections] = useState<BlueprintSection[]>(initial?.spec.sections ?? [emptySection('explain')]);
  const [dirty, setDirty] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  const touch = () => setDirty(true);
  const setSection = (i: number, change: Partial<BlueprintSection>) => {
    setSections((list) =>
      list.map((s, j) => {
        if (j !== i) return s;
        const next = { ...s, ...change };
        // Keep the format valid for the assessment type.
        if (change.assessment && !ASSESSMENT_FORMATS[change.assessment].includes(next.format)) next.format = ASSESSMENT_FORMATS[change.assessment][0]!;
        return next;
      }),
    );
    touch();
  };

  const limit = parseOptionalNumber(timeLimit);
  const spec: BlueprintSpec = { version: BLUEPRINT_VERSION, sections, timeLimitMinutes: Number.isNaN(limit) ? null : limit };
  const problem = Number.isNaN(limit) ? 'Use a number for the time limit' : validateBlueprint({ name, description, spec });

  const save = async () => {
    setShowErrors(true);
    if (problem) throw new Error(problem);
    const input = { name: name.trim(), description: description.trim(), courseId, spec: cleanSpec(spec) };
    await mutate(['practice'], async () => {
      if (initial) await blueprintsRepo.update(db(), initial.id, input);
      else {
        await blueprintsRepo.create(db(), input);
        showToast({ message: `${input.name} saved` });
      }
    });
  };

  return (
    <FormSheet
      title={initial ? 'Edit blueprint' : 'New blueprint'}
      saveLabel={initial ? 'Save' : 'Create'}
      onSave={save}
      canSave={name.trim().length > 0}
      dirty={dirty}
      onDelete={
        initial
          ? async () => {
              const ok = await confirm({ title: `Delete ${initial.name}?`, message: 'Exams made from it keep their questions.', confirmLabel: 'Delete', destructive: true });
              if (!ok) return false;
              await mutate(['practice'], () => blueprintsRepo.remove(db(), initial.id));
              return true;
            }
          : undefined
      }
    >
      {!initial ? (
        <View style={{ gap: space[2] }}>
          <FieldLabel label="Start from" />
          <View style={styles.chips}>
            {BLUEPRINT_TEMPLATES.map((t) => (
              <Chip
                key={t.name}
                role="button"
                label={t.name}
                selected={false}
                onPress={() => {
                  setName(t.name);
                  setDescription(t.description);
                  setSections(t.spec.sections.map((s) => ({ ...s, topics: [...s.topics] })));
                  setTimeLimit(t.spec.timeLimitMinutes != null ? String(t.spec.timeLimitMinutes) : '');
                  touch();
                }}
              />
            ))}
          </View>
        </View>
      ) : null}
      <TextField
        label="Name"
        required
        value={name}
        onChangeText={(v) => {
          setName(v);
          touch();
        }}
        placeholder="Midterm style"
      />
      <TextField
        label="Description"
        value={description}
        onChangeText={(v) => {
          setDescription(v);
          touch();
        }}
        multiline
        placeholder="What this exam should show"
      />
      <CoursePicker
        courses={courses}
        value={courseId}
        allowNone
        onChange={(v) => {
          setCourseId(v);
          touch();
        }}
      />
      <TextField
        label="Time limit"
        helper="Minutes, optional"
        keyboardType="number-pad"
        value={timeLimit}
        onChangeText={(v) => {
          setTimeLimit(v);
          touch();
        }}
      />
      <Text variant="label">
        Sections · {blueprintQuestionCount(spec)} questions · {blueprintPoints(spec)} points
      </Text>
      {sections.map((s, i) => (
        <View key={i} style={{ gap: space[3] }}>
          <Divider />
          <View style={styles.sectionHead}>
            <Text variant="bodyMedium" style={{ flex: 1 }}>
              Section {i + 1}: {ASSESSMENT_LABELS[s.assessment]}
            </Text>
            {sections.length > 1 ? (
              <Button
                label="Remove"
                size="sm"
                variant="ghost"
                icon={Trash2}
                onPress={() => {
                  setSections((list) => list.filter((_, j) => j !== i));
                  touch();
                }}
              />
            ) : null}
          </View>
          <View style={styles.chips}>
            {ASSESSMENT_TYPES.map((a) => (
              <Chip key={a} label={ASSESSMENT_LABELS[a]} selected={s.assessment === a} onPress={() => setSection(i, { assessment: a })} />
            ))}
          </View>
          <Text variant="small" tone="muted">
            {ASSESSMENT_HINTS[s.assessment]}
          </Text>
          <View style={{ gap: space[2] }}>
            <FieldLabel label="Answer format" />
            <View style={styles.chips}>
              {ASSESSMENT_FORMATS[s.assessment].map((f) => (
                <Chip key={f} label={QUESTION_TYPE_LABELS[f]} selected={s.format === f} onPress={() => setSection(i, { format: f })} />
              ))}
            </View>
          </View>
          <View style={styles.pair}>
            <View style={styles.half}>
              <Stepper label="Questions" value={s.count} min={1} max={MAX_SECTION_COUNT} onChange={(count) => setSection(i, { count })} />
            </View>
            <View style={styles.half}>
              <Stepper label="Points each" value={s.points} min={0.5} max={MAX_SECTION_POINTS} step={0.5} onChange={(points) => setSection(i, { points })} />
            </View>
          </View>
          <View style={styles.chips}>
            {DIFFICULTY_OPTIONS.map((d) => (
              <Chip key={d.value} label={d.label} selected={s.difficulty === d.value} onPress={() => setSection(i, { difficulty: d.value })} />
            ))}
          </View>
          <TextField
            label="Topics"
            helper="Comma separated; empty means any topic"
            value={s.topics.join(', ')}
            onChangeText={(t) => setSection(i, { topics: t.split(',').map((x) => x.trimStart()) })}
          />
        </View>
      ))}
      {sections.length < MAX_SECTIONS ? (
        <View style={{ flexDirection: 'row' }}>
          <Button
            label="Add section"
            icon={Plus}
            onPress={() => {
              setSections((list) => [...list, emptySection('calculate')]);
              touch();
            }}
          />
        </View>
      ) : null}
      {showErrors && problem ? (
        <Text variant="small" tone="danger">
          {problem}
        </Text>
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  pair: { flexDirection: 'row', gap: space[3], flexWrap: 'wrap' },
  half: { flex: 1, minWidth: 160 },
});
